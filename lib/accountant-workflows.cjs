const crypto = require("node:crypto");
const MathUtil = require("../public/household-math.js");
const Classification = require("./classification.cjs");
const Receipt = require("./receipt-validation.cjs");

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}
function requireAccountant(user) {
  if (user !== "Accountant") fail(403, "Only the Accountant can post this.");
}
function requirePartner(user) {
  if (!["Partner A", "Partner B"].includes(user)) fail(403, "A household partner must answer or approve this.");
}
function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function target(state, transactionId, index) {
  const transaction = (state.transactions || []).find((item) => item.id === transactionId && item.type === "expense" && item.status === "Actual");
  if (!transaction) fail(404, "That expense no longer exists.");
  const receipt = (state.groceryReceipts || []).find((item) => item.expenseTransactionId === transaction.id || item.id === transaction.receiptId);
  const record = Number.isSafeInteger(index) ? (receipt?.items?.[index] || transaction.splits?.[index]) : transaction;
  if (!record || (Number.isSafeInteger(index) && !transaction.splits?.[index])) fail(404, "That expense item no longer exists.");
  return { transaction, receipt, record };
}
function fingerprint(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function proposalTarget(state, change) {
  if (change.kind === "bill") return null;
  if (change.kind === "receipt-match") {
    const receipt = (state.groceryReceipts || []).find((item) => item.id === change.receiptId);
    if (!receipt) fail(404, "That receipt no longer exists.");
    return { id: receipt.id, matched: receipt.matched === true };
  }
  const found = target(state, change.transactionId, change.index);
  if (["classification", "category"].includes(change.kind)) return found.record;
  return { transaction: found.transaction, receipt: found.receipt };
}
function ensureNoReturns(state, transaction) {
  if ((state.returnTasks || []).some((task) => task.transactionId === transaction.id) ||
      (state.transactions || []).some((item) => item.refundFor === transaction.id) ||
      Number(transaction.refundedCents || 0) > 0) {
    fail(400, "This expense has a return or refund. Correct it through the receipt workflow so the return stays accurate.");
  }
}
function applyMarkOrCategory(state, transaction, index, field, value, reason, user) {
  const { record } = target(state, transaction.id, index);
  const split = Number.isSafeInteger(index) ? transaction.splits?.[index] : null;
  const records = [...new Set([record, split].filter(Boolean))];
  const prior = records.map((item) => ({ classification:item.classification, confirmed:item.classificationConfirmed, confidence:item.classificationConfidence }));
  if (field === "classification") records.forEach((item) => {
    if (item.category === "Other" && item.categoryConfirmed !== true &&
        (item.classificationConfidence === "low" || item.classificationSource === "needs owner review")) item.categoryNeedsReview = true;
  });
  Classification.applyClassificationUpdates(state, transaction, [{ index, [field]: value, confirmed: true }],
    { reason, changedBy: user });
  if (field === "category") records.forEach((item, position) => {
    item.categoryConfirmed = true;
    delete item.categoryNeedsReview;
    if (prior[position].classification === undefined) delete item.classification;
    else item.classification = prior[position].classification;
    if (prior[position].confirmed === undefined) delete item.classificationConfirmed;
    else item.classificationConfirmed = prior[position].confirmed;
    if (prior[position].confidence === undefined) delete item.classificationConfidence;
    else item.classificationConfidence = prior[position].confidence;
  });
}
function validateChange(state, input) {
  if (!input || typeof input !== "object") fail(400, "Choose a proposed change.");
  const kind = input.kind;
  if (kind === "bill") {
    const bill = input.bill || {};
    const amount = String(bill.amount || "");
    if (!String(bill.name || "").trim() || String(bill.name).length > 100 ||
        !MathUtil.isNonNegativeDecimal(amount, 2) || MathUtil.toCents(amount) <= 0 ||
        !validDate(bill.date) || !["Joint", "Partner A", "Partner B"].includes(bill.owner) ||
        !["automatic", "manual"].includes(bill.paymentMethod) ||
        !["Fixed", "Variable"].includes(bill.fixedVariable) ||
        !(state.accounts || []).some((account) => account.id === bill.paidFromAccountId && ["cash", "liability"].includes(account.kind) && !account.closed)) {
      fail(400, "Enter a bill name, positive amount, valid due date, owner, payment method, type, and paying account.");
    }
    return { kind, bill: { name: String(bill.name).trim(), amount: MathUtil.toCents(amount) / 100, date: bill.date,
      owner: bill.owner, paymentMethod: bill.paymentMethod, fixedVariable: bill.fixedVariable,
      paidFromAccountId: bill.paidFromAccountId } };
  }
  if (kind === "receipt-match") {
    const change = { kind, receiptId: String(input.receiptId || "") };
    proposalTarget(state, change);
    return change;
  }
  if (!["classification", "category", "expense-date", "expense-amount"].includes(kind)) fail(400, "Choose a supported change.");
  const change = { kind, transactionId: String(input.transactionId || ""),
    ...(Number.isSafeInteger(input.index) ? { index: input.index } : {}) };
  const found = target(state, change.transactionId, change.index);
  if (kind === "classification") {
    if (!Classification.MARKS.has(input.value)) fail(400, "Choose Needs or Wants.");
    change.value = input.value;
  } else if (kind === "category") {
    if (!Receipt.EXPENSE_CATEGORIES.has(input.value)) fail(400, "Choose an expense category.");
    change.value = input.value;
  } else if (kind === "expense-date") {
    if (!validDate(input.value)) fail(400, "Enter a valid expense date.");
    change.value = input.value;
  } else {
    if (!MathUtil.isNonNegativeDecimal(String(input.value || ""), 2) || MathUtil.toCents(input.value) <= 0) fail(400, "Enter a positive expense amount to the cent.");
    ensureNoReturns(state, found.transaction);
    change.value = MathUtil.toCents(input.value);
    const lines = found.receipt?.items || found.transaction.splits;
    if (found.receipt && (!found.transaction.splits || found.transaction.splits.length !== lines?.length ||
        lines.reduce((sum, item) => sum + Number(item.lineTotalCents), 0) !== Receipt.transactionCents(found.transaction))) {
      fail(400, "The receipt lines do not agree with the ledger. Correct the receipt details before proposing an amount change.");
    }
    if (lines?.length) {
      if (!Array.isArray(input.lineAmounts) || input.lineAmounts.length !== lines.length) fail(400, "Enter an amount for every item so the lines add up to the corrected total.");
      change.lineAmounts = input.lineAmounts.map((value, index) => {
        const text = String(value);
        const negative = found.receipt?.items?.[index]?.kind === "discount";
        const valid = negative ? /^-\d+(?:\.\d{1,2})?$/.test(text) : MathUtil.isNonNegativeDecimal(text, 2);
        if (!valid) fail(400, "Enter valid line amounts to the cent.");
        const cents = MathUtil.toCents(text);
        const quantity = found.receipt?.items?.[index]?.quantity || 1;
        if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(quantity) || quantity <= 0 || cents % quantity !== 0) {
          fail(400, "Each receipt line amount must divide exactly by its quantity.");
        }
        return cents;
      });
      if (change.lineAmounts.reduce((sum, value) => sum + value, 0) !== change.value) fail(400, "The corrected item amounts must add up to the corrected expense amount.");
    }
  }
  return change;
}
function postProposal(state, input, user) {
  requireAccountant(user);
  const description = String(input.description || "").trim();
  if (!description || description.length > 1000) fail(400, "Describe the proposal in up to 1,000 characters.");
  const change = validateChange(state, input.change);
  const proposal = { id: crypto.randomUUID(), description, change, createdAt: new Date().toISOString(), author: user,
    fingerprint: fingerprint(proposalTarget(state, change)) };
  (state.accountantProposals ||= []).unshift(proposal);
}
function history(state, name, from, to, user, reason) {
  (state.classificationChanges ||= []).unshift({ id: crypto.randomUUID(), target: "accountant-workflow",
    targetName: name, field: "activity", from, to, reason, changedAt: new Date().toISOString(), changedBy: user });
}
function decideProposal(state, id, decision, user) {
  requirePartner(user);
  const proposals = state.accountantProposals || [];
  const proposal = proposals.find((item) => item.id === id);
  if (!proposal) fail(404, "This proposal was already answered or no longer exists.");
  if (!["approve", "decline"].includes(decision)) fail(400, "Choose Approve or Decline.");
  if (decision === "approve") {
    const change = proposal.change;
    if (fingerprint(proposalTarget(state, change)) !== proposal.fingerprint) fail(409, "The record changed after this proposal was posted. Ask the Accountant to make a new proposal.");
    if (change.kind === "bill") {
      const bill = change.bill;
      if (!(state.accounts || []).some((account) => account.id === bill.paidFromAccountId && ["cash", "liability"].includes(account.kind) && !account.closed)) {
        fail(409, "The paying account is no longer available.");
      }
      (state.schedule ||= []).push({ id: crypto.randomUUID(), ...bill, type: "bill", cadence: "Monthly", status: "Expected",
        active: true, dueDay: Number(bill.date.slice(8, 10)) });
    } else if (change.kind === "receipt-match") {
      const receipt = state.groceryReceipts.find((item) => item.id === change.receiptId);
      receipt.matched = true;
    } else {
      const { transaction, receipt } = target(state, change.transactionId, change.index);
      if (["category", "classification"].includes(change.kind)) {
        applyMarkOrCategory(state, transaction, change.index, change.kind, change.value, "Approved from an accountant proposal", user);
      } else if (change.kind === "expense-date") {
        transaction.date = change.value;
        if (receipt) receipt.date = change.value;
      } else {
        ensureNoReturns(state, transaction);
        const old = Receipt.transactionCents(transaction);
        const delta = change.value - old;
        const applied = receipt || transaction.manual === true || Number.isSafeInteger(transaction.balanceAppliedCents);
        if (applied && delta !== 0) {
          const candidates = (state.accounts || []).filter((item) => transaction.accountId
            ? item.id === transaction.accountId : item.name === transaction.account && item.owner === transaction.owner);
          if (candidates.length !== 1 || !["cash", "liability"].includes(candidates[0].kind)) fail(409, "The expense's paying account cannot be identified safely.");
          const account = candidates[0];
          const balance = MathUtil.toCents(account.balance) + (account.kind === "liability" ? delta : -delta);
          if (balance < 0) fail(400, `The corrected amount would make ${account.name}'s balance negative. Nothing was changed.`);
          account.balance = balance / 100;
          account.balanceCents = balance;
          if (Number.isSafeInteger(transaction.balanceAppliedCents)) transaction.balanceAppliedCents += delta;
        }
        transaction.amount = change.value / 100;
        transaction.amountCents = change.value;
        if (transaction.splits?.length) transaction.splits.forEach((item, index) => {
          item.amountCents = change.lineAmounts[index]; item.amount = item.amountCents / 100;
        });
        if (receipt) {
          receipt.receiptTotalCents = change.value;
          receipt.expenseTotalCents = change.value;
          receipt.items.forEach((item, index) => {
            item.lineTotalCents = change.lineAmounts[index];
            item.unitPriceCents = item.lineTotalCents / (item.quantity || 1);
            if (item.amountCents !== undefined) item.amountCents = item.lineTotalCents;
            if (item.amount !== undefined) item.amount = item.lineTotalCents / 100;
          });
        }
      }
    }
    history(state, "Accountant proposal", proposal.description, "Approved and applied", user, "Approved from an accountant proposal");
  } else {
    history(state, "Accountant proposal", proposal.description, "Declined", user, "Declined accountant proposal; no proposed change applied");
  }
  state.accountantProposals = proposals.filter((item) => item.id !== id);
}

module.exports = { postProposal, decideProposal };
