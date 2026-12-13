const crypto = require("node:crypto");
const HouseholdMath = require("../public/household-math.js");

const EXPENSE_CATEGORIES = new Set([
  "Groceries",
  "Housing & Utilities",
  "Transit & Fuel",
  "Childcare",
  "Medical",
  "Dining",
  "Shopping",
  "Subscriptions",
  "Other"
]);
const MAX_ATTACHMENT_BYTES = 1_500_000;

function merchantKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function validateReceiptInput(input) {
  if (!input || typeof input !== "object") throw new Error("Receipt details are required.");
  const merchant = String(input.merchant || "").trim();
  const date = String(input.date || "");
  const accountId = String(input.accountId || "");
  const owner = String(input.owner || "");
  const receiptTotalCents = Number(input.receiptTotalCents);
  const items = input.items;
  if (!merchant || merchant.length > 100) throw new Error("Enter a store name up to 100 characters.");
  const parsedDate = new Date(`${date}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date) {
    throw new Error("Enter a valid receipt date.");
  }
  if (!accountId || !["Partner A", "Partner B", "Joint"].includes(owner)) throw new Error("Choose a payment account.");
  if (!Number.isSafeInteger(receiptTotalCents) || receiptTotalCents <= 0) throw new Error("Enter a receipt total greater than zero.");
  if (!Array.isArray(items) || items.length < 1 || items.length > 300) throw new Error("Add between 1 and 300 receipt items.");
  let itemsTotalCents = 0;
  const normalizedItems = items.map((item) => {
    const name = String(item.name || "").trim();
    const quantity = Number(item.quantity);
    const unitPriceCents = Number(item.unitPriceCents);
    const lineTotalCents = Number(item.lineTotalCents);
    const kind = item.kind || "item";
    const category = String(item.category || "");
    const classification = String(item.classification || "");
    const wantOwner = item.wantOwner;
    if (wantOwner !== undefined && (!["Partner A", "Partner B", "Joint"].includes(wantOwner) || classification !== "Wants")) {
      throw new Error("Choose a valid person or Shared for each want.");
    }
    const classificationConfirmed = item.classificationConfirmed === true;
    if (!name || name.length > 120 || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999 ||
        !["item", "discount"].includes(kind) ||
        !Number.isSafeInteger(unitPriceCents) || (kind === "item" && unitPriceCents < 0) || (kind === "discount" && unitPriceCents >= 0) ||
        !Number.isSafeInteger(lineTotalCents) || lineTotalCents !== quantity * unitPriceCents ||
        !Number.isSafeInteger(quantity * unitPriceCents) ||
        !EXPENSE_CATEGORIES.has(category)) {
      throw new Error("Each item needs a name, whole-number quantity, exact unit price, line total, and expense category.");
    }
    itemsTotalCents += lineTotalCents;
    return {
      name, quantity, unitPriceCents, lineTotalCents, category, kind,
      ...(classification === "Essentials" || classification === "Wants" ? { classification } : {}),
      ...(wantOwner !== undefined ? { wantOwner } : {}),
      classificationConfirmed,
      classificationConfidence: ["high", "medium", "low"].includes(item.classificationConfidence) ? item.classificationConfidence : "low",
      classificationSource: String(item.classificationSource || "needs owner review").slice(0, 60)
    };
  });
  if (itemsTotalCents !== receiptTotalCents) {
    throw new Error(`Items total ${formatCents(itemsTotalCents)}; receipt total is ${formatCents(receiptTotalCents)}. Difference: ${formatCents(receiptTotalCents - itemsTotalCents)}.`);
  }

  let attachment = null;
  if (input.attachment !== undefined && input.attachment !== null) {
    const type = String(input.attachment.type || "");
    const name = String(input.attachment.name || "receipt");
    const dataUrl = String(input.attachment.dataUrl || "");
    const match = dataUrl.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([a-z0-9+/=]+)$/i);
    if (!match || match[1].toLowerCase() !== type.toLowerCase() ||
        !(type === "application/pdf" || (type.startsWith("image/") && type !== "image/svg+xml"))) {
      throw new Error("Attach a supported image or PDF receipt.");
    }
    const byteLength = Buffer.from(match[2], "base64").length;
    if (byteLength > MAX_ATTACHMENT_BYTES) {
      throw new Error("Receipt files must be 1.5 MB or smaller so they can be stored with household data.");
    }
    attachment = { type, name: name.slice(0, 180), dataBase64: match[2], byteLength };
  }

  return {
    merchant, date, accountId, owner, receiptTotalCents, items: normalizedItems, attachment,
    classificationOverrideConfirmed: input.classificationOverrideConfirmed === true
  };
}

function formatCents(cents) {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  return `${sign}$${Math.floor(absolute / 100).toLocaleString("en-CA")}.${String(absolute % 100).padStart(2, "0")}`;
}

function safeReceipt(receipt) {
  const { attachmentDataBase64, ...visible } = receipt;
  return { ...visible, matched: receipt.matched === true, hasAttachment: Boolean(attachmentDataBase64) };
}

function saveOcrCorrections(state, input) {
  const corrections = input?.ocrCorrections;
  if (!corrections || typeof corrections !== "object") return;
  const cleanText = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
  const rules = [];
  const merchant = corrections.merchant;
  if (merchant) {
    const rawText = cleanText(merchant.rawText, 120);
    const correctedText = cleanText(merchant.correctedText, 100);
    if (!rawText || !correctedText) fail(400, "Receipt store corrections need both the detected and corrected names.");
    if (merchantKey(rawText) !== merchantKey(correctedText)) {
      rules.push({ kind: "merchant", rawText, correctedText, rawMerchant: "" });
    }
  }
  if (corrections.items !== undefined && (!Array.isArray(corrections.items) || corrections.items.length > 100)) {
    fail(400, "Receipt category corrections must contain at most 100 line items.");
  }
  for (const item of corrections.items || []) {
    const rawText = cleanText(item?.rawText, 120);
    const correctedText = cleanText(item?.correctedText, 60);
    const rawMerchant = cleanText(item?.rawMerchant, 120);
    if (!rawText || !rawMerchant || !EXPENSE_CATEGORIES.has(correctedText)) {
      fail(400, "Receipt category corrections need a detected store, item, and valid category.");
    }
    rules.push({ kind: "category", rawText, correctedText, rawMerchant });
  }
  if (!rules.length) return;
  state.receiptCorrections ||= [];
  for (const rule of rules) {
    const existing = state.receiptCorrections.find((entry) =>
      entry.kind === rule.kind && merchantKey(entry.rawText) === merchantKey(rule.rawText) &&
      merchantKey(entry.rawMerchant) === merchantKey(rule.rawMerchant));
    if (existing) existing.correctedText = rule.correctedText;
    else state.receiptCorrections.push({ id: crypto.randomUUID(), ...rule });
  }
}

function transactionCents(transaction) {
  if (Number.isSafeInteger(transaction?.amountCents)) return transaction.amountCents;
  return HouseholdMath.toCents(transaction?.amount);
}

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function applyItemCategories(state, transaction, itemCategories) {
  const receipt = (state.groceryReceipts || []).find((item) =>
    item.id === transaction.receiptId || item.expenseTransactionId === transaction.id);
  if (!receipt?.items?.length) fail(400, "This expense has no line items. Split it by category and amount instead.");
  if (!Array.isArray(itemCategories) || itemCategories.length !== receipt.items.length) fail(400, "Choose a category for every line item.");
  itemCategories.forEach((category, index) => {
    if (!EXPENSE_CATEGORIES.has(String(category))) fail(400, "Choose an existing expense category for each item.");
    receipt.items[index].category = String(category);
  });
  const total = receipt.items.reduce((sum, item) => sum + Number(item.lineTotalCents), 0);
  if (total !== transactionCents(transaction)) fail(400, "Line items must add up to the expense total.");
  transaction.splits = receipt.items.map((item) => ({
    name: item.name,
    category: item.category,
    ...(item.wantOwner !== undefined ? { wantOwner: item.wantOwner } : {}),
    amount: item.lineTotalCents / 100,
    amountCents: item.lineTotalCents
  }));
  const categories = [...new Set(transaction.splits.map((split) => split.category))];
  transaction.category = categories.length === 1 ? categories[0] : "Split purchase";
}

function removeReceiptDependents(state, receipt) {
  const transactionId = receipt.expenseTransactionId;
  const tasks = (state.returnTasks || []).filter((task) =>
    task.receiptId === receipt.id || task.transactionId === transactionId);
  const refundIds = new Set(tasks.map((task) => task.refundTransactionId).filter(Boolean));
  const refunds = (state.transactions || []).filter((transaction) =>
    refundIds.has(transaction.id) || transaction.refundFor === transactionId);

  for (const refund of refunds) {
    const account = (state.accounts || []).find((item) => item.id === refund.accountId);
    if (!account) continue;
    const refundCents = Number.isSafeInteger(refund.amountCents)
      ? refund.amountCents
      : HouseholdMath.toCents(refund.amount);
    const direction = account.kind === "liability" ? 1 : -1;
    account.balance = (HouseholdMath.toCents(account.balance) + direction * refundCents) / 100;
  }

  const refundTransactionIds = new Set(refunds.map((transaction) => transaction.id));
  state.transactions = (state.transactions || []).filter((transaction) =>
    !refundTransactionIds.has(transaction.id));
  for (const transaction of state.transactions) {
    if (transaction.receiptId === receipt.id) {
      delete transaction.receiptId;
      delete transaction.matchStatus;
      delete transaction.receiptMatchRole;
    }
    if (transaction.receiptSuggestionId === receipt.id) delete transaction.receiptSuggestionId;
    if (Array.isArray(transaction.rejectedReceiptIds)) {
      transaction.rejectedReceiptIds = transaction.rejectedReceiptIds.filter((id) => id !== receipt.id);
    }
  }
  state.returnTasks = (state.returnTasks || []).filter((task) =>
    task.receiptId !== receipt.id && task.transactionId !== transactionId);
  state.classificationChanges = (state.classificationChanges || []).filter((change) =>
    change.target !== transactionId && change.target !== receipt.id);
}

module.exports = {
  EXPENSE_CATEGORIES,
  MAX_ATTACHMENT_BYTES,
  formatCents,
  applyItemCategories,
  removeReceiptDependents,
  safeReceipt,
  saveOcrCorrections,
  transactionCents,
  validateReceiptInput
};
