const crypto = require("node:crypto");
const HouseholdMath = require("../public/household-math.js");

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
    goals: [],
    taxDeductions: [],
    groceryReceipts: [],
    receiptCorrections: [],
    openingInvestmentContributions: [],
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
    ...(previous.profileNames ? { profileNames: previous.profileNames } : {}),
    ...(previous.accountantCredential ? { accountantCredential: previous.accountantCredential } : {}),
    ...(previous.workspaceCredential ? { workspaceCredential: previous.workspaceCredential } : {})
  };
}

function saveProfileNames(state, input) {
  if (!input || typeof input !== "object" || ["partnerA", "partnerB", "household"].some((key) => typeof input[key] !== "string")) {
    throw error(400, "Enter valid display names.");
  }
  const clean = (value) => value.trim().slice(0, 40);
  state.profileNames = {
    "Partner A": clean(input.partnerA) || "Partner A",
    "Partner B": clean(input.partnerB) || "Partner B"
  };
  state.household = clean(input.household) || state.household;
}

function saveBudget(state, targets) {
  if (!Array.isArray(state.budget) || !Array.isArray(targets) || targets.length !== state.budget.length ||
      targets.some((target) => !HouseholdMath.isNonNegativeDecimal(String(target), 2) ||
        HouseholdMath.toCents(target) > 10000) ||
      targets.reduce((sum, target) => sum + HouseholdMath.toCents(target), 0) !== 10000) {
    throw error(400, "The five budget shares must add up to exactly 100%.");
  }
  state.budget = state.budget.map((item, index) => ({ ...item, target: HouseholdMath.fixedDecimal(String(targets[index]), 2) }));
}

function saveCategoryPlanPercentages(state, values) {
  const categories = HouseholdMath.CATEGORY_PLAN_CATEGORIES;
  if (!values || typeof values !== "object" || Array.isArray(values) ||
      Object.keys(values).length !== categories.length ||
      categories.some((category) => !Number.isSafeInteger(values[category]) || values[category] < 0 || values[category] > 10000) ||
      categories.reduce((sum, category) => sum + values[category], 0) !== 10000) {
    throw error(400, "Category allocations must add up to exactly 100%.");
  }
  state.categoryPlanPercentages = values;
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

function verifyWorkspacePasscode(state, passcode, fallback) {
  if (typeof passcode !== "string" || passcode.length > 128) return false;
  if (state.workspaceCredential) {
    const expected = Buffer.from(state.workspaceCredential.hash, "hex");
    const actual = crypto.scryptSync(passcode, state.workspaceCredential.salt, 32);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }
  if (typeof fallback !== "string" || !fallback) return false;
  const expected = Buffer.from(fallback);
  const actual = Buffer.from(passcode);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function changeWorkspacePasscode(state, currentPasscode, newPasscode, fallback) {
  if (!verifyWorkspacePasscode(state, currentPasscode, fallback)) {
    throw error(401, "The current workspace passcode did not match. Nothing was changed.");
  }
  if (typeof newPasscode !== "string" || newPasscode.length < 8 || newPasscode.length > 128) {
    throw error(400, "The new workspace passcode must be between 8 and 128 characters.");
  }
  if (verifyAccountantPasscode(state, newPasscode)) {
    throw error(400, "The workspace passcode must differ from the Accountant passcode.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  state.workspaceCredential = { salt, hash: crypto.scryptSync(newPasscode, salt, 32).toString("hex") };
}

function publicState(state) {
  const { accountantCredential, workspaceCredential, releaseReset, testAccountCleanup, ...visible } = state;
  return { ...visible, accountantPasscodeSet: Boolean(accountantCredential) };
}

function setWantOwner(state, normalized, transactionId, input) {
  if (!input || !["Partner A", "Partner B", "Joint"].includes(input.wantOwner) ||
      !(input.index === null || (Number.isSafeInteger(input.index) && input.index >= 0))) {
    throw error(400, "Choose a person or Shared for this want.");
  }
  const transaction = (state.transactions || []).find((item) => item.id === transactionId && item.type === "expense" && item.status === "Actual");
  const shown = (normalized.transactions || []).find((item) => item.id === transactionId);
  if (!transaction || !shown) throw error(404, "This expense is no longer available.");
  if (input.index === null && transaction.splits?.length) throw error(409, "This expense now has items. Reopen it and try again.");
  const receipt = (state.groceryReceipts || []).find((item) => item.expenseTransactionId === transactionId || item.id === transaction.receiptId);
  const shownReceipt = (normalized.groceryReceipts || []).find((item) => item.expenseTransactionId === transactionId || item.id === transaction.receiptId);
  const index = input.index;
  const item = index === null ? transaction : transaction.splits?.[index];
  const shownItem = index === null ? shown : shownReceipt?.items?.[index] || shown.splits?.[index];
  const receiptItem = index === null ? null : receipt?.items?.[index];
  if (!item || !shownItem || (receipt && index !== null && !receiptItem) ||
      (index !== null && String(shownItem.name || "") !== String(input.itemName || ""))) {
    throw error(409, "This item changed or is no longer available. Reopen the expense and try again.");
  }
  if (shownItem.classification !== "Wants") throw error(409, "This item is no longer marked as a want.");
  item.wantOwner = input.wantOwner;
  if (receiptItem) receiptItem.wantOwner = input.wantOwner;
}

function saveMessage(state, input, user, id) {
  if (user !== "Accountant") throw error(403, "Only the Accountant can post or edit messages.");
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

function deleteMessage(state, id, user) {
  if (user !== "Accountant") throw error(403, "Only the Accountant can delete messages.");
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

function saveManualTransfer(state, input, id, remove = false) {
  const existing = id && (state.transactions || []).find((item) => item.id === id);
  if (id && (!existing || existing.manualTransfer !== true)) throw error(404, "Manual transfer not found.");
  const changes = new Map();
  const add = (accountId, amount) => changes.set(accountId, (changes.get(accountId) || 0) + amount);
  if (existing) {
    const oldAmount = HouseholdMath.toCents(existing.amount);
    add(existing.sourceAccountId, oldAmount);
    add(existing.targetAccountId, -oldAmount);
  }
  let source;
  let target;
  let cents;
  let date;
  let note;
  if (!remove) {
    date = String(input?.date || "");
    const parsedDate = new Date(`${date}T12:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw error(400, "Enter a valid transfer date.");
    }
    if (!HouseholdMath.isNonNegativeDecimal(input?.amount, 2)) throw error(400, "Enter a positive amount to the cent.");
    cents = HouseholdMath.toCents(input.amount);
    if (!Number.isSafeInteger(cents) || cents <= 0) throw error(400, "Enter a positive amount to the cent.");
    source = state.accounts.find((account) => account.id === input.sourceAccountId && !account.closed && ["cash", "investment"].includes(account.kind));
    target = state.accounts.find((account) => account.id === input.targetAccountId && !account.closed && ["cash", "investment"].includes(account.kind));
    if (!source || !target || source.id === target.id) throw error(400, "Choose two different open cash or investment accounts.");
    note = String(input.note || "").trim();
    if (note.length > 500) throw error(400, "The transfer note must be 500 characters or fewer.");
    add(source.id, -cents);
    add(target.id, cents);
  }
  const balances = [];
  for (const [accountId, delta] of changes) {
    const account = state.accounts.find((item) => item.id === accountId && ["cash", "investment"].includes(item.kind));
    if (!account) throw error(409, "A linked account is missing; the transfer cannot be reversed.");
    const balance = HouseholdMath.toCents(account.balance) + delta;
    if (!Number.isSafeInteger(balance) || balance < 0) throw error(409, `The transfer would make ${account.name}'s balance negative. Update the balance before continuing.`);
    balances.push({ account, balance });
  }
  for (const entry of balances) {
    entry.account.balance = entry.balance / 100;
    entry.account.balanceCents = entry.balance;
  }
  if (remove) {
    state.transactions = state.transactions.filter((item) => item.id !== id);
    return;
  }
  const transaction = {
    ...(existing || {}), id: id || crypto.randomUUID(), date,
    merchant: `${source.name} → ${target.name}`, amount: cents / 100, amountCents: cents,
    category: "Internal transfer", type: "transfer", owner: source.owner,
    account: source.name, sourceAccountId: source.id, targetAccountId: target.id,
    status: "Actual", note, manual: true, manualTransfer: true
  };
  if (existing) state.transactions[state.transactions.indexOf(existing)] = transaction;
  else state.transactions.unshift(transaction);
}

function saveManualDebtPayment(state, input, id, remove = false) {
  const transaction = (state.transactions || []).find((item) => item.id === id);
  if (!transaction || !transaction.manual || transaction.type !== "transfer" || transaction.category !== "Debt repayment") {
    throw error(404, "Manual debt payment not found.");
  }
  const oldSources = state.accounts.filter((account) => account.kind === "cash" &&
    (transaction.sourceAccountId ? account.id === transaction.sourceAccountId : account.name === transaction.account && account.owner === transaction.owner));
  const oldDebt = state.accounts.find((account) => account.id === transaction.debtAccountId && account.kind === "liability");
  if (oldSources.length !== 1 || !oldDebt) throw error(409, "The original cash or debt account cannot be identified. No changes were made.");
  const oldCents = HouseholdMath.toCents(transaction.amount);
  if (!Number.isSafeInteger(oldCents) || oldCents <= 0) throw error(409, "The original payment amount is invalid. No changes were made.");

  const changes = new Map();
  const add = (account, cents) => changes.set(account, (changes.get(account) || 0) + cents);
  add(oldSources[0], oldCents);
  add(oldDebt, oldCents);
  let source;
  let debt;
  let cents;
  let date;
  let merchant;
  if (!remove) {
    date = String(input?.date || "");
    const parsedDate = new Date(`${date}T12:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw error(400, "Enter a valid payment date.");
    }
    if (!HouseholdMath.isNonNegativeDecimal(input?.amount, 2)) throw error(400, "Enter a positive amount to the cent.");
    cents = HouseholdMath.toCents(input.amount);
    if (!Number.isSafeInteger(cents) || cents <= 0) throw error(400, "Enter a positive amount to the cent.");
    source = state.accounts.find((account) => account.id === input.sourceAccountId && account.kind === "cash");
    debt = state.accounts.find((account) => account.id === input.debtAccountId && account.kind === "liability");
    if (!source || !debt) throw error(400, "Choose a cash account and a debt account.");
    merchant = typeof input.merchant === "string" ? input.merchant.trim() : "";
    if (!merchant || merchant.length > 100) throw error(400, "Enter a payment description of at most 100 characters.");
    add(source, -cents);
    add(debt, -cents);
  }
  const balances = [];
  for (const [account, delta] of changes) {
    if (!HouseholdMath.isNonNegativeDecimal(account.balance, 2)) throw error(409, `The balance of ${account.name} is invalid. No changes were made.`);
    const balance = HouseholdMath.toCents(account.balance) + delta;
    if (!Number.isSafeInteger(balance) || balance < 0) throw error(409, `The payment would make ${account.name}'s balance negative. No changes were made.`);
    balances.push({ account, balance });
  }
  for (const entry of balances) {
    entry.account.balance = entry.balance / 100;
    entry.account.balanceCents = entry.balance;
  }
  if (remove) {
    state.transactions = state.transactions.filter((item) => item.id !== id);
  } else {
    Object.assign(transaction, { date, merchant, amount: cents / 100, amountCents: cents, owner: source.owner,
      account: source.name, sourceAccountId: source.id, debtAccountId: debt.id });
  }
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
    goals: "Financial goal",
    taxDeductions: "Tax receipt", groceryReceipts: "Expense receipt", homeStock: "Home stock",
    creditScoreHistory: "Credit score", accountantMessages: "Accountant message", returnTasks: "Return task",
    receiptCorrections: "Receipt correction", openingInvestmentContributions: "Opening investment contribution"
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
    budget: "Budget shares", categoryAllocations: "Category limits", categoryPlanPercentages: "Category limits", categoryBudgetAdjustments: "Budget adjustments",
    investmentRooms: "Investment room", debtPlanMonthlyTarget: "Debt plan", merchantRules: "Merchant rules",
    accountantFlags: "Accountant flags", accountantMessage: "Accountant note",
    profileNames: "Partner display names", household: "Household name",
    workspaceCredential: "Workspace passcode", accountantCredential: "Accountant passcode"
  })) {
    if (!same(before[key], after[key])) record(key, label, "Earlier", "Updated");
  }
}

module.exports = { emptyState, setAccountantPasscode, verifyAccountantPasscode, verifyWorkspacePasscode, changeWorkspacePasscode, publicState, setWantOwner, saveBudget, saveCategoryPlanPercentages, saveMessage, deleteMessage, editReturnTask, saveManualTransfer, saveManualDebtPayment, saveProfileNames, recordActivity };
