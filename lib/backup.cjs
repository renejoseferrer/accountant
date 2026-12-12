const crypto = require("node:crypto");

function fail(message) {
  const error = new Error(message);
  error.status = 400;
  throw error;
}

function readBackup(bytes) {
  let envelope;
  let state;
  try {
    envelope = JSON.parse(bytes.toString("utf8"));
    if (!envelope || envelope.format !== "ferrer-accounting-full-backup" || envelope.version !== 1 ||
        typeof envelope.snapshot !== "string" || typeof envelope.sha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(envelope.sha256) ||
        crypto.createHash("sha256").update(envelope.snapshot).digest("hex") !== envelope.sha256) {
      fail("This is not a valid complete Ferrer backup. Older records-only downloads cannot be restored.");
    }
    state = JSON.parse(envelope.snapshot);
  } catch (error) {
    if (error.status) throw error;
    fail("This is not a valid complete Ferrer backup. Older records-only downloads cannot be restored.");
  }
  if (!state || typeof state !== "object" || Array.isArray(state) ||
      typeof state.household !== "string" ||
      ["accounts", "transactions", "budget", "schedule", "taxDeductions", "merchantRules", "history"].some((key) => !Array.isArray(state[key])) ||
      ["goals", "groceryReceipts", "classificationChanges", "accountantMessages", "returnTasks", "creditScoreHistory",
        "homeStock", "receiptCorrections", "openingInvestmentContributions", "accountantProposals", "accountantQuestions",
        "accountantAnswerRules"].some((key) => state[key] !== undefined && !Array.isArray(state[key])) ||
      Object.hasOwn(state, "accountantCredential") || Object.hasOwn(state, "workspaceCredential")) {
    fail("The backup is incomplete or invalid. Nothing was changed.");
  }
  for (const key of ["accounts", "transactions", "budget", "schedule", "taxDeductions", "merchantRules", "history",
    "goals", "groceryReceipts", "classificationChanges", "accountantMessages", "returnTasks", "creditScoreHistory",
    "homeStock", "receiptCorrections", "openingInvestmentContributions", "accountantProposals", "accountantQuestions",
    "accountantAnswerRules"]) {
    if ((state[key] || []).some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
      fail("The backup contains invalid records. Nothing was changed.");
    }
  }
  if (state.accounts.some((account) => typeof account.id !== "string" || typeof account.name !== "string" ||
      !["cash", "investment", "liability"].includes(account.kind) || !Number.isFinite(Number(account.balance))) ||
      state.transactions.some((item) => typeof item.id !== "string" || typeof item.date !== "string" ||
        !Number.isFinite(Number(item.amount))) ||
      state.budget.some((item) => typeof item.category !== "string" || !Number.isFinite(Number(item.target))) ||
      state.groceryReceipts?.some((receipt) => typeof receipt.id !== "string" ||
        (receipt.attachmentDataBase64 !== undefined && (typeof receipt.attachmentDataBase64 !== "string" ||
          receipt.attachmentDataBase64.length % 4 !== 0 ||
          !/^[A-Za-z0-9+/]*={0,2}$/.test(receipt.attachmentDataBase64) ||
          Buffer.from(receipt.attachmentDataBase64, "base64").toString("base64") !== receipt.attachmentDataBase64)))) {
    fail("The backup contains invalid account, record, or receipt data. Nothing was changed.");
  }
  return { state, createdAt: typeof envelope.createdAt === "string" && !Number.isNaN(Date.parse(envelope.createdAt)) ? envelope.createdAt : null };
}

function summary(state) {
  return { records: (state.transactions || []).length, accounts: (state.accounts || []).length,
    receipts: (state.groceryReceipts || []).length };
}

function restoreState(current, backup, user) {
  const restored = backup.state;
  if (current.accountantCredential) restored.accountantCredential = current.accountantCredential;
  if (current.workspaceCredential) restored.workspaceCredential = current.workspaceCredential;
  restored.classificationChanges ||= [];
  restored.classificationChanges.unshift({
    id: crypto.randomUUID(), target: "restore", targetName: "Workspace restored",
    field: "activity", from: "Current book", to: "Restored from a backup",
    reason: "Household workspace restore", changedAt: new Date().toISOString(), changedBy: user
  });
  return restored;
}

module.exports = { readBackup, summary, restoreState };
