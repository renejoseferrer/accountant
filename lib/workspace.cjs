const crypto = require("node:crypto");

function error(status, message) {
  const result = new Error(message);
  result.status = status;
  return result;
}

function emptyState(seed, previous = {}) {
  return {
    household: previous.household || seed.household,
    budget: seed.budget.map((item) => ({ ...item })),
    accounts: [],
    transactions: [],
    schedule: [],
    taxDeductions: [],
    groceryReceipts: [],
    merchantRules: [],
    history: [],
    creditScoreHistory: [],
    homeStock: [],
    returnTasks: [],
    classificationChanges: [],
    accountantMessages: [],
    accountantFlags: {},
    investmentRooms: {},
    categoryBudgetAdjustments: {},
    debtPlanExtraMonthly: 0,
    ...(previous.releaseReset ? { releaseReset: previous.releaseReset } : {}),
    ...(previous.testAccountCleanup ? { testAccountCleanup: true } : {}),
    ...(previous.accountantCredential ? { accountantCredential: previous.accountantCredential } : {})
  };
}

function setAccountantPasscode(state, passcode) {
  if (typeof passcode !== "string" || passcode.length < 8 || passcode.length > 128) {
    throw error(400, "The Accountant passcode must be between 8 and 128 characters.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  state.accountantCredential = { salt, hash: crypto.scryptSync(passcode, salt, 32).toString("hex") };
}

function verifyAccountantPasscode(state, passcode) {
  const credential = state.accountantCredential;
  if (!credential || typeof passcode !== "string" || passcode.length > 128) return false;
  const expected = Buffer.from(credential.hash, "hex");
  const actual = crypto.scryptSync(passcode, credential.salt, 32);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function publicState(state) {
  const { accountantCredential, releaseReset, testAccountCleanup, ...visible } = state;
  return { ...visible, accountantPasscodeSet: Boolean(accountantCredential) };
}

function saveMessage(state, input, user, id) {
  const title = String(input.title || "").trim();
  const body = String(input.body || "").trim();
  if (!title || title.length > 120 || !body || body.length > 2000) {
    throw error(400, "Enter a title and message (up to 120 and 2,000 characters).");
  }
  state.accountantMessages ||= [];
  let message = id ? state.accountantMessages.find((entry) => entry.id === id) : null;
  if (id && !message) throw error(404, "Message not found.");
  const kind = input.kind === "flag" ? "flag" : "message";
  const transactionId = kind === "flag" ? String(input.transactionId || "") : "";
  if (kind === "flag" && !(state.transactions || []).some((transaction) => transaction.id === transactionId)) {
    throw error(400, "Choose a financial record for the flag.");
  }
  if (!message) {
    message = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), author: user };
    state.accountantMessages.unshift(message);
  }
  Object.assign(message, { title, body, kind, transactionId, updatedAt: new Date().toISOString(), updatedBy: user });
  return message;
}

function deleteMessage(state, id) {
  const messages = state.accountantMessages || [];
  if (!messages.some((entry) => entry.id === id)) throw error(404, "Message not found.");
  state.accountantMessages = messages.filter((entry) => entry.id !== id);
}

function editReturnTask(task, returnBy, user) {
  if (task.status !== "open") throw error(409, "Only an open return task can be edited.");
  if (returnBy && (!/^\d{4}-\d{2}-\d{2}$/.test(returnBy) ||
      Number.isNaN(Date.parse(`${returnBy}T12:00:00Z`)) ||
      new Date(`${returnBy}T12:00:00Z`).toISOString().slice(0, 10) !== returnBy)) {
    throw error(400, "Enter a valid return-by date.");
  }
  task.returnBy = returnBy || null;
  task.updatedAt = new Date().toISOString();
  task.updatedBy = user;
  return task;
}

function recordActivity(before, after, user) {
  const same = (left, right) => JSON.stringify(left, (key, value) => key === "_demo" ? undefined : value) ===
    JSON.stringify(right, (key, value) => key === "_demo" ? undefined : value);
  const record = (target, targetName, from, to) => {
    after.classificationChanges ||= [];
    after.classificationChanges.unshift({
      id: crypto.randomUUID(), target, targetName, field: "activity", from, to,
      reason: "Household workspace update", changedAt: new Date().toISOString(), changedBy: user
    });
  };
  for (const [key, label] of Object.entries({
    accounts: "Account", transactions: "Ledger record", schedule: "Scheduled item",
    taxDeductions: "Tax receipt", groceryReceipts: "Expense receipt", homeStock: "Home stock",
    creditScoreHistory: "Credit score", accountantMessages: "Accountant message", returnTasks: "Return task"
  })) {
    const oldItems = new Map((before[key] || []).map((item) => [item.id, item]));
    const newItems = new Map((after[key] || []).map((item) => [item.id, item]));
    for (const id of new Set([...oldItems.keys(), ...newItems.keys()])) {
      const oldItem = oldItems.get(id);
      const newItem = newItems.get(id);
      if (same(oldItem, newItem)) continue;
      const item = newItem || oldItem;
      const name = item.name || item.merchant || item.itemName || item.title || label;
      record(`${key}:${id}`, `${label}: ${name}`, oldItem ? "Recorded" : "Not recorded", newItem ? (oldItem ? "Updated" : "Recorded") : "Removed");
    }
  }
  for (const [key, label] of Object.entries({
    budget: "Budget shares", categoryAllocations: "Category limits", categoryBudgetAdjustments: "Budget adjustments",
    investmentRooms: "Investment room", debtPlanExtraMonthly: "Debt plan", merchantRules: "Merchant rules",
    accountantFlags: "Accountant flags", accountantMessage: "Accountant note"
  })) {
    if (!same(before[key], after[key])) record(key, label, "Earlier", "Updated");
  }
}

module.exports = { emptyState, setAccountantPasscode, verifyAccountantPasscode, publicState, saveMessage, deleteMessage, editReturnTask, recordActivity };
