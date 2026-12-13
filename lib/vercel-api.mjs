import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createRequire } from "node:module";
import { neon } from "@neondatabase/serverless";
import seedState from "../data/household.json" with { type: "json" };

const require = createRequire(import.meta.url);
const HouseholdMath = require("../public/household-math.js");
const ReceiptValidation = require("./receipt-validation.cjs");
const Classification = require("./classification.cjs");
const Workspace = require("./workspace.cjs");
const ArchiveExport = require("./archive-export.cjs");
const Backup = require("./backup.cjs");
const AccountantWorkflows = require("./accountant-workflows.cjs");
const MAX_BODY_BYTES = 5_000_000;
const COOKIE_NAME = "accountant_session";
let sql;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function moneyCents(value) {
  return HouseholdMath.toCents(value);
}

function normalizeMoneyState(state) {
  const addCents = (record, key) => {
    if (record[key] !== undefined && record[key] !== null) {
      record[key] = moneyCents(record[key]) / 100;
      record[`${key}Cents`] = moneyCents(record[key]);
    }
  };
  (state.accounts || []).forEach((account) => {
    ["balance", "startingBalance", "minimumPayment", "monthlyPayment", "limit", "acb", "contributionRoom"].forEach((key) => addCents(account, key));
    if (account.apr !== undefined && account.apr !== null) account.apr = HouseholdMath.fixedDecimal(String(account.apr), 2);
    if (account.allocation) {
      for (const key of Object.keys(account.allocation)) account.allocation[key] = HouseholdMath.fixedDecimal(String(account.allocation[key]), 2);
    }
    if (!account.assetLiquidity && account.kind === "cash") account.assetLiquidity = "liquid";
    if (!account.assetLiquidity && account.kind === "investment") account.assetLiquidity = "illiquid";
    if (account.id === "visa-j" && !account.statementDate) account.statementDate = "2026-11-27";
  });
  (state.transactions || []).forEach((transaction) => {
    addCents(transaction, "amount");
    (transaction.splits || []).forEach((split) => addCents(split, "amount"));
    if (transaction.id === "t9" && !transaction.targetAccountId) transaction.targetAccountId = "tfsa-a";
    if (transaction.type === "income" && /salary|paycheque|paycheck/i.test(`${transaction.category || ""} ${transaction.merchant || ""}`) && !transaction.payAllocationCents) {
      const categories = [["Needs","Essentials"],["Wants","Fun / Wants"],["Debt Repayment","Debt Payoff"],["Savings","General Savings"],["Investments","Investments / Wealth"]];
      const basisPoints = categories.map(([, category]) =>
        HouseholdMath.toBasisPoints(String(state.budget?.find((item)=>item.category===category)?.target ?? 0)));
      const amounts = HouseholdMath.allocateBasisPointCents(transaction.amountCents, basisPoints);
      transaction.payAllocationCents = Object.fromEntries(categories.map(([label], index) => [label, amounts[index]]));
      transaction.isPay=true;
    }
  });
  (state.schedule || []).forEach((item) => {
    addCents(item, "amount");
    addCents(item, "grossAmount");
  });
  (state.taxDeductions || []).forEach((item) => addCents(item, "amount"));
  (state.groceryReceipts || []).forEach((receipt) => {
    addCents(receipt, "tax");
    (receipt.items || []).forEach((item) => addCents(item, "amount"));
  });
  (state.history || []).forEach((item) => addCents(item, "netWorth"));
  (state.budget || []).forEach((item) => { item.target = HouseholdMath.fixedDecimal(String(item.target), 2); });
  state.creditScoreHistory ||= [];
  addCents(state, "debtPlanExtraMonthly");
  addCents(state, "debtPlanMonthlyTarget");
  Classification.classifyState(state);
  return state;
}

function publicState(state) {
  return {
    ...Workspace.publicState(state),
    groceryReceipts: (state.groceryReceipts || []).map(ReceiptValidation.safeReceipt)
  };
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers
    }
  });
}

async function requestBody(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    throw new HttpError(413, "Request is too large.");
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "Invalid JSON request.");
  }
}

function databaseClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new HttpError(503, "Configure DATABASE_URL with your Neon pooled connection string in the Vercel project settings.");
  }
  if (!sql) sql = neon(connectionString);
  return sql;
}

async function loadRow(raw = false) {
  const query = databaseClient();
  const rows = await query`SELECT id, state, version FROM household_state WHERE id = 'household' LIMIT 1`;
  if (!rows.length) throw new HttpError(503, "The household workspace is not available.");
  const state = JSON.parse(JSON.stringify(rows[0].state));
  return { ...rows[0], state: raw ? state : normalizeMoneyState(state) };
}

async function commitState(mutator, user, route) {
  const query = databaseClient();
  const transfer = route === "manual-transfers" || route.startsWith("manual-transfers/") || route.startsWith("manual-debt-payments/") || route === "profile-names" || route === "accountant/passcode" || route === "workspace/passcode" || route === "budget-shares" || route.startsWith("accountant-workflows/") || route.startsWith("accountant-messages") || route.startsWith("want-owner/");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await loadRow(transfer);
    const state = JSON.parse(JSON.stringify(row.state));
    const value = await mutator(state);
    if (!transfer) normalizeMoneyState(state);
    if (user && route !== "start-fresh" && !route.startsWith("want-owner/")) Workspace.recordActivity(row.state, state, user);
    const updated = await query`
      UPDATE household_state
      SET state = ${JSON.stringify(state)}::jsonb,
          version = ${Number(row.version) + 1},
          updated_at = now()
      WHERE id = 'household' AND version = ${Number(row.version)}
      RETURNING state, version
    `;
    if (updated.length) return { state: updated[0].state, value };
  }
  throw new HttpError(409, "The household changed at the same time. Please retry your update.");
}

function cookieFromRequest(request) {
  const cookie = request.headers.get("cookie") || "";
  const part = cookie.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${COOKIE_NAME}=`));
  return part ? part.slice(COOKIE_NAME.length + 1) : "";
}

function createSession(user) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new HttpError(503, "Configure SESSION_SECRET in the Vercel project settings.");
  const payload = Buffer.from(JSON.stringify({ user, exp: Math.floor(Date.now() / 1000) + 43_200 })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function currentUser(request) {
  const secret = process.env.SESSION_SECRET;
  const token = cookieFromRequest(request);
  if (!secret || !token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  let supplied;
  try { supplied = Buffer.from(signature, "base64url"); } catch { return null; }
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return session.exp > Math.floor(Date.now() / 1000) && ["Partner A", "Partner B", "Accountant"].includes(session.user) ? session.user : null;
  } catch {
    return null;
  }
}

function sessionCookie(value, maxAge) {
  return `${COOKIE_NAME}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

function normalizeDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function csvRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') { field += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(field.trim()); field = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function categorize(description, mcc = "") {
  const code = String(mcc);
  if (code === "5411") return "Groceries";
  if (["5812", "5814"].includes(code)) return "Dining";
  if (code === "4900") return "Housing & Utilities";
  if (["5541", "5542", "4111", "4121"].includes(code)) return "Transit & Fuel";
  if (code === "4899") return "Subscriptions";
  if (["8011", "8021", "8031", "8041", "8062", "5912"].includes(code)) return "Medical";
  const text = description.toLowerCase();
  if (/grocery|market|costco|walmart|superstore|loblaw/.test(text)) return "Groceries";
  if (/restaurant|cafe|coffee|uber eats|skip|dining/.test(text)) return "Dining";
  if (/hydro|electric|water|internet|rent|mortgage|utility/.test(text)) return "Housing & Utilities";
  if (/shell|esso|petro|transit|uber|gas/.test(text)) return "Transit & Fuel";
  if (/netflix|spotify|subscription|apple.com/.test(text)) return "Subscriptions";
  if (/pharmacy|medical|clinic|dentist/.test(text)) return "Medical";
  if (/daycare|childcare/.test(text)) return "Childcare";
  return "Shopping";
}

function parseImport(text, account) {
  const rows = csvRows(text);
  if (rows.length < 2) throw new HttpError(400, "The CSV needs a header row and at least one transaction.");
  const headers = rows[0].map((header) => header.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const find = (options) => headers.findIndex((header) => options.includes(header));
  const dateIndex = find(["date", "transactiondate", "posteddate", "transaction"]);
  const nameIndex = find(["description", "merchant", "name", "details", "payee"]);
  const mccIndex = find(["mcc", "merchantcategorycode", "merchantcategory"]);
  const amountIndex = find(["amount", "transactionamount"]);
  const debitIndex = find(["debit", "withdrawal", "withdrawals"]);
  const creditIndex = find(["credit", "deposit", "deposits"]);
  if (dateIndex < 0 || nameIndex < 0 || (amountIndex < 0 && debitIndex < 0 && creditIndex < 0)) {
    throw new HttpError(400, "Could not find Date, Description/Merchant, and Amount columns.");
  }

  const seen = new Set();
  const imported = [];
  for (const row of rows.slice(1)) {
    const date = normalizeDate(row[dateIndex]);
    const merchant = (row[nameIndex] || "").trim();
    const parseAmount = (value) => Number(String(value || "").replace(/[$,\s]/g, "").replace(/^\((.*)\)$/, "-$1")) || 0;
    const amount = debitIndex >= 0 || creditIndex >= 0
      ? parseAmount(row[creditIndex]) - parseAmount(row[debitIndex])
      : parseAmount(row[amountIndex]);
    if (!date || !merchant || !Number.isFinite(amount) || amount === 0) continue;

    const lower = merchant.toLowerCase();
    const routed = /e[- ]?transfer|transfer between|internal transfer/.test(lower)
      ? { type: "transfer", category: "Internal transfer" }
      : /visa payment|card payment|credit card payment|loan payment|payment to (?:visa|mastercard|loan)/.test(lower)
        ? { type: "transfer", category: "Debt repayment" }
        : /tfsa contribution|rrsp contribution|fhsa contribution|brokerage|questrade|wealthsimple|investment contribution/.test(lower)
          ? { type: "transfer", category: "Investment contribution" }
          : /savings contribution|savings transfer|emergency fund|high interest savings|hisa/.test(lower)
            ? { type: "transfer", category: "General savings" }
            : null;
    const type = routed?.type || ((account.kind === "liability" ? amount > 0 : amount < 0) ? "expense" : "income");
    const value = Math.abs(amount);
    const fingerprint = `${date}|${value.toFixed(2)}|${account.last4 || ""}|${type}`;
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    imported.push({
      id: randomBytes(16).toString("hex"),
      date,
      merchant,
      amount: value,
      category: routed?.category || (type === "expense" ? categorize(merchant, mccIndex < 0 ? "" : row[mccIndex]) : "Salary"),
      owner: account.owner || "Joint",
      account: account.name || "Imported account",
      type,
      status: "Actual",
      note: "CSV import",
      last4: account.last4 || "",
      mcc: mccIndex < 0 ? "" : row[mccIndex]
    });
  }
  return imported;
}

function reconcileExpected(state, transaction) {
  if (transaction.type !== "income" && transaction.type !== "expense" && transaction.category !== "Debt repayment") return;
  const type = transaction.type === "income" ? "income" : "bill";
  const match = state.schedule
    .filter((scheduled) => scheduled.status === "Expected" && scheduled.type === type)
    .map((scheduled) => ({
      scheduled,
      days: Math.abs((new Date(`${scheduled.date}T12:00:00`) - new Date(`${transaction.date}T12:00:00`)) / 86_400_000),
      difference: Math.abs(transaction.amount - scheduled.amount) / scheduled.amount
    }))
    .filter((candidate) => candidate.days <= 3 && candidate.difference <= 0.15)
    .sort((a, b) => a.days - b.days || a.difference - b.difference)[0];
  if (match) {
    match.scheduled.status = "Actual / Cleared";
    match.scheduled.amount = transaction.amount;
    match.scheduled.date = transaction.date;
  }
}

async function routeApi(request, route, user) {
  const mutateState = (mutator) => commitState(mutator, user, route);
  const mutateWithBody = async (incoming, mutator) => {
    const input = await requestBody(incoming);
    return mutateState((state) => mutator(state, input));
  };
  if (route === "health" && request.method === "GET") return json({ status: "ok" });
  if (route === "plaid/status" && request.method === "GET") {
    return json({ configured: false, unavailable: true });
  }

  if (route === "session" && request.method === "GET") {
    return json({ user: currentUser(request) });
  }
  if (route === "profile-names" && request.method === "GET") {
    const row = await loadRow(true);
    return json({ names: row.state.profileNames || {} });
  }
  if (route === "accountant/status" && request.method === "GET") {
    return json({ passcodeSet: Boolean((await loadRow()).state.accountantCredential) });
  }
  if (route === "login" && request.method === "POST") {
    const { partner, passcode } = await requestBody(request);
    if (!process.env.DEMO_PASSCODE || !process.env.SESSION_SECRET) {
      throw new HttpError(503, "Configure the workspace passcode and session secret in the Vercel project settings.");
    }
    const loginState = (await loadRow(true)).state;
    const valid = partner === "Accountant"
      ? !Workspace.verifyWorkspacePasscode(loginState, passcode, process.env.DEMO_PASSCODE) && Workspace.verifyAccountantPasscode(loginState, passcode)
      : ["Partner A", "Partner B"].includes(partner) && Workspace.verifyWorkspacePasscode(loginState, passcode, process.env.DEMO_PASSCODE);
    if (!valid) {
      throw new HttpError(401, "Choose a profile and enter its passcode.");
    }
    const token = createSession(partner);
    return json({ user: partner }, 200, { "Set-Cookie": sessionCookie(token, 43_200) });
  }
  if (route === "logout" && request.method === "POST") {
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
  }
  if (route.startsWith("plaid/")) {
    throw new HttpError(503, "Plaid token storage is not configured. Use the Canadian CSV importer.");
  }
  if (!user) throw new HttpError(401, "Please sign in to your household workspace.");
  if (route.startsWith("want-owner/") && request.method === "PUT") {
    const id = decodeURIComponent(route.slice("want-owner/".length));
    const input = await requestBody(request);
    const { state } = await mutateState((current) =>
      Workspace.setWantOwner(current, normalizeMoneyState(JSON.parse(JSON.stringify(current))), id, input));
    return json({ state: publicState(normalizeMoneyState(JSON.parse(JSON.stringify(state)))) });
  }
  if (route === "profile-names" && request.method === "PUT") {
    const input = await requestBody(request);
    const { state } = await mutateState((current) => Workspace.saveProfileNames(current, input));
    return json({ names: state.profileNames, household: state.household });
  }
  if (route === "budget-shares" && request.method === "PUT") {
    const { state } = await mutateWithBody(request, (current, input) => Workspace.saveBudget(current, input.targets));
    return json({ budget: state.budget });
  }
  if ((route === "manual-transfers" && request.method === "POST") ||
      (route.startsWith("manual-transfers/") && ["PUT", "DELETE"].includes(request.method))) {
    const id = route === "manual-transfers" ? null : decodeURIComponent(route.slice("manual-transfers/".length));
    if (route !== "manual-transfers" && !id) throw new HttpError(400, "Choose a transfer.");
    const input = request.method === "DELETE" ? null : await requestBody(request);
    const { state } = await mutateState((current) => Workspace.saveManualTransfer(current, input, id, request.method === "DELETE"));
    return json({ state: publicState(normalizeMoneyState(JSON.parse(JSON.stringify(state)))) });
  }
  if (route.startsWith("manual-debt-payments/") && ["PUT", "DELETE"].includes(request.method)) {
    const id = decodeURIComponent(route.slice("manual-debt-payments/".length));
    if (!id) throw new HttpError(400, "Choose a debt payment.");
    const input = request.method === "DELETE" ? null : await requestBody(request);
    const { state } = await mutateState((current) => Workspace.saveManualDebtPayment(current, input, id, request.method === "DELETE"));
    return json({ state: publicState(normalizeMoneyState(JSON.parse(JSON.stringify(state)))) });
  }
  if (route === "accountant/passcode" && request.method === "POST") {
    if (!process.env.DEMO_PASSCODE) throw new HttpError(503, "Configure the workspace passcode in the Vercel project settings.");
    await mutateWithBody(request, (current, input) => {
      if (Workspace.verifyWorkspacePasscode(current, input.passcode, process.env.DEMO_PASSCODE)) {
        throw new HttpError(400, "The Accountant passcode must be different from the workspace passcode.");
      }
      Workspace.setAccountantPasscode(current, input.passcode);
    });
    return json({ ok: true });
  }
  if (route === "workspace/passcode" && request.method === "POST") {
    await mutateWithBody(request, (current, input) =>
      Workspace.changeWorkspacePasscode(current, input.currentPasscode, input.newPasscode, process.env.DEMO_PASSCODE));
    return json({ ok: true });
  }
  if (route.startsWith("accounts/") && request.method === "DELETE") {
    const id = decodeURIComponent(route.slice("accounts/".length));
    const { state } = await mutateState((current) => {
      if (!current.accounts.some((account) => account.id === id)) throw new HttpError(404, "Account not found.");
      current.accounts = current.accounts.filter((account) => account.id !== id);
    });
    return json({ state: publicState(state) });
  }
  if (route === "start-fresh" && request.method === "POST") {
    const { passcode } = await requestBody(request);
    if (!process.env.DEMO_PASSCODE) throw new HttpError(503, "Configure the workspace passcode in the Vercel project settings.");
    const { state } = await mutateState((current) => {
      if (!Workspace.verifyWorkspacePasscode(current, passcode, process.env.DEMO_PASSCODE)) {
        throw new HttpError(401, "The workspace passcode did not match. Nothing was deleted.");
      }
      const fresh = Workspace.emptyState(seedState, current);
      for (const key of Object.keys(current)) delete current[key];
      Object.assign(current, fresh);
    });
    return json({ state: publicState(state) });
  }
  if (route === "accountant-messages" && request.method === "POST") {
    const { state } = await mutateWithBody(request, (current, input) => Workspace.saveMessage(current, input, user));
    return json({ state: publicState(normalizeMoneyState(JSON.parse(JSON.stringify(state)))) }, 201);
  }
  if (route.startsWith("accountant-messages/") && ["PATCH", "DELETE"].includes(request.method)) {
    const id = decodeURIComponent(route.slice("accountant-messages/".length));
    const input = request.method === "PATCH" ? await requestBody(request) : null;
    const { state } = await mutateState((current) => {
      if (request.method === "DELETE") Workspace.deleteMessage(current, id, user);
      else Workspace.saveMessage(current, input, user, id);
    });
    return json({ state: publicState(normalizeMoneyState(JSON.parse(JSON.stringify(state)))) });
  }
  if (route.startsWith("accountant-workflows/") && ["POST", "DELETE"].includes(request.method)) {
    const path = route.slice("accountant-workflows/".length).split("/");
    const input = request.method === "POST" ? await requestBody(request) : {};
    const { state } = await mutateState((current) => {
      if (path[0] === "proposals" && path.length === 1 && request.method === "POST") AccountantWorkflows.postProposal(current, input, user);
      else if (path[0] === "proposals" && path.length === 3 && request.method === "POST") AccountantWorkflows.decideProposal(current, decodeURIComponent(path[1]), path[2], user);
      else throw new HttpError(404, "Accountant action not found.");
    });
    return json({ state: publicState(normalizeMoneyState(JSON.parse(JSON.stringify(state)))) });
  }
  if (route === "accountant-flags" && request.method === "PUT") {
    const { state } = await mutateWithBody(request, (current, input) => {
      if (typeof input.id !== "string" || !input.id || input.id.length > 500 || !["open", "dealt with"].includes(input.status)) {
        throw new HttpError(400, "Choose a flag and a valid state.");
      }
      current.accountantFlags ||= {};
      current.accountantFlags[input.id] = { status: input.status, changedBy: user, changedAt: new Date().toISOString() };
    });
    return json({ state: publicState(state) });
  }

  if (route === "state" && request.method === "GET") {
    const row = await loadRow();
    return json({ state: publicState(row.state), user });
  }
  if (route === "archive" && request.method === "GET") {
    const row = await loadRow(true);
    const params = new URL(request.url).searchParams;
    const createdAt = params.get("createdAt") || new Date().toISOString();
    if (Number.isNaN(Date.parse(createdAt))) throw new HttpError(400, "Invalid backup date.");
    if (params.has("version") && params.get("version") !== String(row.version)) {
      throw new HttpError(409, "The book changed during the download. Please download it again.");
    }
    const archive = ArchiveExport.buildArchive(row.state, createdAt);
    if (params.has("offset")) {
      const offset = Number(params.get("offset"));
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > archive.length) throw new HttpError(400, "Invalid download position.");
      const end = Math.min(offset + 1_500_000, archive.length);
      return json({ data: archive.subarray(offset, end).toString("base64"), next: end, total: archive.length, version: String(row.version) });
    }
    return new Response(archive, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(archive.length),
        "Content-Disposition": 'attachment; filename="ferrer-accounting-records.zip"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  }
  if (route.startsWith("restore/") && request.method === "POST") {
    const query = databaseClient();
    const input = await requestBody(request);
    const sessionHash = createHash("sha256").update(cookieFromRequest(request)).digest("hex");
    if (route === "restore/begin") {
      const count = Number(input.count);
      if (!Number.isSafeInteger(count) || count < 1 || count > 256) throw new HttpError(400, "The backup is too large to restore.");
      await query`CREATE TABLE IF NOT EXISTS household_restore_upload (upload_id text NOT NULL, session_hash text NOT NULL, part integer NOT NULL, data text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (upload_id, part))`;
      await query`DELETE FROM household_restore_upload WHERE created_at < now() - interval '1 hour'`;
      const id = randomBytes(32).toString("hex");
      await query`INSERT INTO household_restore_upload (upload_id, session_hash, part, data) VALUES (${id}, ${sessionHash}, -1, ${String(count)})`;
      return json({ id });
    }
    const id = typeof input.id === "string" && /^[a-f0-9]{64}$/.test(input.id) ? input.id : "";
    if (!id) throw new HttpError(400, "The backup upload is invalid. Nothing was changed.");
    const header = await query`SELECT data FROM household_restore_upload WHERE upload_id = ${id} AND session_hash = ${sessionHash} AND part = -1 AND created_at >= now() - interval '1 hour'`;
    if (!header.length) throw new HttpError(400, "The backup upload expired. Choose the file again.");
    const count = Number(header[0].data);
    if (route === "restore/part") {
      const part = Number(input.part);
      if (!Number.isSafeInteger(part) || part < 0 || part >= count || typeof input.data !== "string" ||
          input.data.length > 700_000 || input.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)) {
        throw new HttpError(400, "The backup upload is invalid. Nothing was changed.");
      }
      await query`INSERT INTO household_restore_upload (upload_id, session_hash, part, data) VALUES (${id}, ${sessionHash}, ${part}, ${input.data}) ON CONFLICT (upload_id, part) DO UPDATE SET data = EXCLUDED.data WHERE household_restore_upload.session_hash = ${sessionHash}`;
      return json({ ok: true });
    }
    if (route !== "restore/preview" && route !== "restore/confirm") throw new HttpError(404, "API route not found.");
    const parts = [];
    for (let first = 0; first < count; first += 4) {
      const last = first + 4;
      const batch = await query`SELECT part, data FROM household_restore_upload WHERE upload_id = ${id} AND session_hash = ${sessionHash} AND part >= ${first} AND part < ${last} ORDER BY part`;
      parts.push(...batch);
    }
    if (parts.length !== count || parts.some((part, index) => Number(part.part) !== index)) {
      throw new HttpError(400, "The backup upload is incomplete. Nothing was changed.");
    }
    const bytes = Buffer.concat(parts.map((part) => Buffer.from(part.data, "base64")));
    const hash = createHash("sha256").update(bytes).digest("hex");
    const backup = Backup.readBackup(bytes);
    const row = await loadRow(true);
    if (route === "restore/preview") {
      return json({ copy: Backup.summary(backup.state), current: Backup.summary(row.state), createdAt: backup.createdAt, version: String(row.version), hash });
    }
    if (!Workspace.verifyWorkspacePasscode(row.state, input.passcode, process.env.DEMO_PASSCODE)) {
      throw new HttpError(401, "The workspace passcode did not match. Nothing was changed.");
    }
    if (String(input.version) !== String(row.version)) {
      throw new HttpError(409, "The book changed since the summary. Choose the backup again to review the latest counts.");
    }
    if (input.hash !== hash) throw new HttpError(409, "The selected backup changed since the summary. Choose it again.");
    const restored = Backup.restoreState(row.state, backup, user);
    const updated = await query`UPDATE household_state SET state = ${JSON.stringify(restored)}::jsonb, version = version + 1, updated_at = now() WHERE id = 'household' AND version = ${row.version} RETURNING version`;
    if (!updated.length) throw new HttpError(409, "The book changed during restore. Nothing was replaced; choose the backup again.");
    try {
      await query`DELETE FROM household_restore_upload WHERE upload_id = ${id} AND session_hash = ${sessionHash}`;
    } catch (error) {
      console.error("Could not remove temporary restore upload:", error);
    }
    return json({ ok: true });
  }
  if (route.startsWith("receipts/") && route.endsWith("/file") && request.method === "GET") {
    const id = decodeURIComponent(route.slice("receipts/".length, -"/file".length));
    const row = await loadRow();
    const receipt = (row.state.groceryReceipts || []).find((item) => item.id === id);
    if (!receipt?.attachmentDataBase64) throw new HttpError(404, "Receipt file not found.");
    const bytes = Buffer.from(receipt.attachmentDataBase64, "base64");
    const safeName = String(receipt.attachmentName || "receipt").replace(/[\r\n"]/g, "_");
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": receipt.attachmentType || "application/octet-stream",
        "Content-Length": String(bytes.length),
        "Content-Disposition": `inline; filename="${safeName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  }
  if (route === "receipts" && request.method === "POST") {
    const { state, value } = await mutateWithBody(request, (current, input) => {
      const requestId = input.requestId;
      if (requestId !== undefined && (typeof requestId !== "string" || !/^[a-f0-9-]{36}$/i.test(requestId))) {
        throw new HttpError(400, "Invalid expense submission identifier.");
      }
      const previous = requestId && (current.groceryReceipts || []).find((receipt) => receipt.requestId === requestId);
      if (previous) return previous;
      const validated = ReceiptValidation.validateReceiptInput(input);
      validated.items = Classification.prepareReceiptClassifications(current, validated);
      const account = current.accounts.find((item) => item.id === validated.accountId && item.owner === validated.owner);
      if (!account || !["cash", "liability"].includes(account.kind)) {
        throw new HttpError(400, "Choose an existing chequing, savings, or credit-card account.");
      }
      if (account.kind === "cash" && moneyCents(account.balance) < validated.receiptTotalCents) {
        const balanceCents = moneyCents(account.balance);
        throw new HttpError(400, `This expense is ${ReceiptValidation.formatCents(validated.receiptTotalCents)}, but ${account.name} has ${ReceiptValidation.formatCents(balanceCents)} available; it is short by ${ReceiptValidation.formatCents(validated.receiptTotalCents - balanceCents)}. Update its balance or choose another payment account.`);
      }
      const id = randomBytes(16).toString("hex");
      const transactionId = randomBytes(16).toString("hex");
      Classification.recordReceiptClassificationOverrides(current, validated, transactionId, user);
      const categories = [...new Set(validated.items.map((item) => item.category))];
      current.transactions.unshift({
        id: transactionId,
        date: validated.date,
        merchant: validated.merchant,
        amount: validated.receiptTotalCents / 100,
        amountCents: validated.receiptTotalCents,
        category: categories.length === 1 ? categories[0] : "Split purchase",
        splits: validated.items.map((item) => ({
          name: item.name,
          category: item.category,
          classification: item.classification,
          classificationConfidence: item.classificationConfidence,
          classificationSource: item.classificationSource,
          classificationConfirmed: item.classificationConfirmed,
          categoryConfirmed: item.categoryConfirmed,
          ...(item.wantOwner !== undefined ? { wantOwner: item.wantOwner } : {}),
          kind: item.kind,
          amount: item.lineTotalCents / 100,
          amountCents: item.lineTotalCents
        })),
        type: "expense",
        owner: account.owner,
        account: account.name,
        accountId: account.id,
        last4: account.last4 || "",
        status: "Actual",
        note: "Receipt expense",
        source: "receipt",
        receiptId: id
      });
      account.balance = (moneyCents(account.balance) +
        (account.kind === "liability" ? validated.receiptTotalCents : -validated.receiptTotalCents)) / 100;
      const receipt = {
        id,
        ...(requestId ? { requestId } : {}),
        merchant: validated.merchant,
        date: validated.date,
        owner: account.owner,
        accountId: account.id,
        receiptTotalCents: validated.receiptTotalCents,
        expenseTotalCents: validated.receiptTotalCents,
        expenseTransactionId: transactionId,
        matched: false,
        items: validated.items,
        ...(validated.attachment ? {
          attachmentType: validated.attachment.type,
          attachmentName: validated.attachment.name,
          attachmentBytes: validated.attachment.byteLength,
          attachmentDataBase64: validated.attachment.dataBase64
        } : {})
      };
      current.groceryReceipts ||= [];
      current.groceryReceipts.unshift(receipt);
      ReceiptValidation.saveOcrCorrections(current, input);
      return receipt;
    });
    return json({ receipt: ReceiptValidation.safeReceipt(value), state: publicState(state) }, 201);
  }
  if (route.startsWith("receipts/") && route.endsWith("/match-status") && request.method === "PATCH") {
    const id = decodeURIComponent(route.slice("receipts/".length, -"/match-status".length));
    const { state, value } = await mutateWithBody(request, (current, update) => {
      if (typeof update.matched !== "boolean") throw new HttpError(400, "Choose whether this receipt is matched to a bank file.");
      const receipt = (current.groceryReceipts || []).find((item) => item.id === id);
      if (!receipt) throw new HttpError(404, "Receipt expense not found.");
      receipt.matched = update.matched;
      return receipt;
    });
    return json({ receipt: ReceiptValidation.safeReceipt(value), state: publicState(state) });
  }
  if (route === "opening-investment-contributions" && request.method === "POST") {
    const { state } = await mutateWithBody(request, (current, input) => {
      const account = current.accounts.find((item) => item.id === input.accountId && item.kind === "investment" && !item.closed);
      const cents = Number(input.amountCents);
      const date = input.date ? normalizeDate(input.date) : null;
      if (!account || !Number.isSafeInteger(cents) || cents <= 0 || (input.date && !date)) {
        throw new HttpError(400, "Choose an open investment account, a positive amount, and an optional valid date.");
      }
      current.openingInvestmentContributions ||= [];
      current.openingInvestmentContributions.unshift({
        id: randomBytes(16).toString("hex"), accountId: account.id, owner: account.owner, amountCents: cents, date
      });
    });
    return json({ state: publicState(state) }, 201);
  }
  if (route === "card-credits" && request.method === "POST") {
    const { state } = await mutateWithBody(request, (current, input) => {
      const debt = current.accounts.find((item) => item.id === input.debtAccountId && item.kind === "liability" && !item.closed);
      const cents = Number(input.amountCents);
      const date = normalizeDate(input.date);
      if (!debt || !Number.isSafeInteger(cents) || cents <= 0 || !date) {
        throw new HttpError(400, "Choose an open debt account, a positive amount, and a valid date.");
      }
      const balanceCents = moneyCents(debt.balance);
      if (cents > balanceCents) {
        throw new HttpError(409, `The credit is ${ReceiptValidation.formatCents(cents)}, but ${debt.name} owes ${ReceiptValidation.formatCents(balanceCents)}. A card credit cannot reduce the balance below $0.00.`);
      }
      debt.balance = (balanceCents - cents) / 100;
      current.transactions.unshift({
        id: randomBytes(16).toString("hex"), date, merchant: String(input.merchant || "").trim().slice(0, 100) || "Card cashback",
        amount: cents / 100, amountCents: cents, category: "Card credit", type: "transfer",
        owner: debt.owner, account: debt.name, debtAccountId: debt.id, status: "Actual",
        note: "Card credit", manual: true
      });
    });
    return json({ state: publicState(state) }, 201);
  }
  if (route.startsWith("receipts/") && request.method === "DELETE") {
    const id = decodeURIComponent(route.slice("receipts/".length));
    const { value } = await mutateState((current) => {
      const index = (current.groceryReceipts || []).findIndex((item) => item.id === id);
      if (index < 0) throw new HttpError(404, "Receipt expense not found.");
      const receipt = current.groceryReceipts[index];
      ReceiptValidation.removeReceiptDependents(current, receipt);
      const original = current.transactions.find((item) => item.id === receipt.expenseTransactionId);
      if (original?.status === "Actual" && original.source === "receipt") {
        const account = current.accounts.find((item) => item.id === receipt.accountId);
        if (account?.kind === "cash") account.balance = (moneyCents(account.balance) + moneyCents(original.amount)) / 100;
        if (account?.kind === "liability") {
          if (moneyCents(account.balance) < moneyCents(original.amount)) {
            throw new HttpError(409, "This credit-card balance has changed since the expense. Review the balance before removing it.");
          }
          account.balance = (moneyCents(account.balance) - moneyCents(original.amount)) / 100;
        }
      }
      current.transactions = current.transactions.filter((item) => item.id !== receipt.expenseTransactionId);
      const linked = current.transactions.find((item) => item.id === receipt.matchedTransactionId);
      if (linked?.receiptId === id) {
        delete linked.receiptId;
        delete linked.matchStatus;
        delete linked.receiptMatchRole;
      }
      current.groceryReceipts.splice(index, 1);
      return true;
    });
    return json({ ok: value });
  }
  if (route === "classification/bulk" && request.method === "POST") {
    const { state, value } = await mutateWithBody(request, (current, update) => {
      if ((!update.category && !update.classification) || !String(update.reason || "").trim()) {
        throw new HttpError(400, "Choose a category or mark and record a reason for the classification change.");
      }
      const grouped = new Map();
      for (const item of Array.isArray(update.items) ? update.items : []) {
        const transaction = current.transactions.find((entry) => entry.id === item.transactionId);
        if (!transaction) throw new HttpError(404, "One of the selected expenses no longer exists.");
        if (!grouped.has(transaction.id)) grouped.set(transaction.id, { transaction, items: [] });
        grouped.get(transaction.id).items.push({
          index: Number.isSafeInteger(item.index) ? item.index : undefined,
          ...(update.category ? { category: update.category } : {}),
          ...(update.classification ? { classification: update.classification } : {}),
          confirmed: true
        });
      }
      try {
        for (const { transaction, items } of grouped.values()) {
          Classification.applyClassificationUpdates(current, transaction, items, { reason: update.reason, changedBy: user });
        }
      } catch (error) {
        throw new HttpError(error.status || 400, error.message);
      }
      return { changed: (update.items || []).length };
    });
    return json({ state: publicState(state), changed: value.changed });
  }
  if (route === "return-tasks" && request.method === "POST") {
    const { state, value } = await mutateWithBody(request, (current, input) => {
      const transaction = current.transactions.find((item) => item.id === input.transactionId);
      if (!transaction || transaction.type !== "expense") throw new HttpError(404, "Choose an expense to consider returning.");
      try {
        return Classification.createReturnTask(current, {
          transaction,
          index: Number.isSafeInteger(input.index) ? input.index : undefined,
          returnBy: input.returnBy || null,
          changedBy: user
        });
      } catch (error) {
        throw new HttpError(error.status || 400, error.message);
      }
    });
    return json({ task: value, state: publicState(state) }, 201);
  }
  if (route.startsWith("return-tasks/") && request.method === "PATCH") {
    const id = decodeURIComponent(route.slice("return-tasks/".length));
    const { state, value } = await mutateWithBody(request, (current, input) => {
      const task = (current.returnTasks || []).find((item) => item.id === id);
      if (!task) throw new HttpError(404, "Return task not found.");
      try {
        return input.status
          ? Classification.finishReturnTask(current, task, { status: input.status, reason: input.reason, changedBy: user })
          : Workspace.editReturnTask(task, input.returnBy, user);
      } catch (error) {
        throw new HttpError(error.status || 400, error.message);
      }
    });
    return json({ task: value, state: publicState(state) });
  }
  if (route.startsWith("return-tasks/") && request.method === "DELETE") {
    const id = decodeURIComponent(route.slice("return-tasks/".length));
    const { state } = await mutateState((current) => {
      const task = (current.returnTasks || []).find((item) => item.id === id);
      if (!task) throw new HttpError(404, "Return task not found.");
      current.returnTasks = current.returnTasks.filter((item) => item.id !== id);
    });
    return json({ state: publicState(state) });
  }
  if (route === "state" && request.method === "PUT") {
    const { state } = await mutateWithBody(request, (current, update) => {
      if (update.investmentRooms !== undefined) {
        const rooms = update.investmentRooms;
        if (!rooms || typeof rooms !== "object" || Object.entries(rooms).some(([type, cents]) =>
          !["TFSA", "RRSP", "FHSA", "Non-Registered"].includes(type) || !Number.isSafeInteger(cents) || cents < 0)) {
          throw new HttpError(400, "Investment room amounts must be non-negative whole cents.");
        }
        current.investmentRooms = rooms;
      }
      if (Array.isArray(update.budget)) {
        const targets = update.budget.map((item) => HouseholdMath.toCents(item.target));
        if (targets.some((value) => !Number.isSafeInteger(value) || value < 0 || value > 10000) || targets.reduce((a, b) => a + b, 0) !== 10000) {
          throw new HttpError(400, "Budget targets must be between 0 and 100 and add up to 100%.");
        }
        current.budget = update.budget.map((item, index) => ({ ...current.budget[index], target: HouseholdMath.fixedDecimal(String(item.target), 2) }));
      }
      if (update.accountantMessage !== undefined) {
        if (!update.accountantMessage || !normalizeDate(update.accountantMessage.date) ||
            typeof update.accountantMessage.text !== "string" || update.accountantMessage.text.length > 2000) {
          throw new HttpError(400, "The accountant message needs a valid date and text up to 2,000 characters.");
        }
        current.accountantMessage = { date: update.accountantMessage.date, text: update.accountantMessage.text };
      }
      if (Array.isArray(update.creditScoreHistory)) {
        if (update.creditScoreHistory.length > 1000 || update.creditScoreHistory.some((entry) =>
          !entry.id || !Number.isInteger(entry.score) || entry.score < 300 || entry.score > 900 ||
          !normalizeDate(entry.date) || !String(entry.source || "").trim() || entry.source.length > 80)) {
          throw new HttpError(400, "Credit score entries need a score from 300 to 900, a valid date, and a source.");
        }
        current.creditScoreHistory = update.creditScoreHistory;
      }
      if (update.categoryAllocations !== undefined) {
        const groups = {
          Needs: ["Housing","Utilities","Food — Needs","Transportation","Insurance","Health & Personal Care","Family & Childcare"],
          Wants: ["Food — Wants","Entertainment & Leisure","Miscellaneous / Irregular"],
          "Debt Repayment": ["Debt Repayment"],
          "Savings & Investments": ["Savings & Investments"]
        };
        const values = update.categoryAllocations;
        if (!values || typeof values !== "object" || Object.values(values).some((value) => !Number.isSafeInteger(value) || value < 0 || value > 10000) ||
            Object.entries(groups).some(([, categories]) => categories.reduce((sum, category) => sum + Number(values[category] || 0), 0) !== 10000)) {
          throw new HttpError(400, "Category allocations must be valid basis points and total 100% within each share.");
        }
        current.categoryAllocations = values;
      }
      if (update.categoryPlanPercentages !== undefined) {
        Workspace.saveCategoryPlanPercentages(current, update.categoryPlanPercentages);
      }
      if (update.categoryBudgetAdjustments !== undefined) {
        const values = update.categoryBudgetAdjustments;
        if (!values || typeof values !== "object" || Object.values(values).some((value) => !Number.isSafeInteger(value)) ||
            Object.values(values).reduce((sum, value) => sum + value, 0) !== 0) {
          throw new HttpError(400, "Budget adjustments must be whole cents and balance to zero.");
        }
        if (update.budgetCoverReason) {
          for (const category of new Set([...Object.keys(current.categoryBudgetAdjustments || {}), ...Object.keys(values)])) {
            const before = Number(current.categoryBudgetAdjustments?.[category] || 0);
            const after = Number(values[category] || 0);
            Classification.recordClassificationChange(current, {
              target: `budget:${category}`, targetName: category, field: "planned adjustment",
              before: `${before} cents`, after: `${after} cents`,
              reason: String(update.budgetCoverReason), changedBy: user
            });
          }
        }
        current.categoryBudgetAdjustments = values;
      }
      if (Array.isArray(update.schedule)) {
        if (update.schedule.length > 300 || update.schedule.some((item) => !Number.isFinite(Number(item.amount)) || Number(item.amount) <= 0 || !normalizeDate(item.date))) {
          throw new HttpError(400, "A schedule entry needs a valid date and positive amount.");
        }
        current.schedule = update.schedule;
      }
      if (Array.isArray(update.goals)) {
        const ids = new Set(update.goals.map((goal) => goal.id));
        const accountIds = new Set(current.accounts.map((account) => account.id));
        if (update.goals.length > 500 || ids.size !== update.goals.length || update.goals.some((goal) =>
          !goal.id || !String(goal.name || "").trim() || goal.name.length > 100 ||
          !Number.isFinite(Number(goal.targetAmount)) || Number(goal.targetAmount) <= 0 ||
          !["Savings", "Investments"].includes(goal.share) ||
          !["Partner A", "Partner B", "Joint"].includes(goal.owner) ||
          (goal.targetDate && !normalizeDate(goal.targetDate)) ||
          !["active", "ended"].includes(goal.status) ||
          !Array.isArray(goal.linkedAccountIds) || goal.linkedAccountIds.some((id) => !accountIds.has(id)))) {
          throw new HttpError(400, "Goals need a name, positive target, valid share and status, and existing linked accounts.");
        }
        current.goals = update.goals;
      }
      if (Array.isArray(update.merchantRules)) {
        if (update.merchantRules.length > 1000 || update.merchantRules.some((rule) =>
          !String(rule.merchant || "").trim() || rule.merchant.length > 100 ||
          !ReceiptValidation.EXPENSE_CATEGORIES.has(rule.category) ||
          !Classification.MARKS.has(rule.classification))) {
          throw new HttpError(400, "Merchant rules need a name, existing category, and Essentials or Wants mark.");
        }
        current.merchantRules = update.merchantRules;
      }
      if (Array.isArray(update.homeStock)) {
        if (update.homeStock.length > 2000 || update.homeStock.some((item) =>
          !String(item.name || "").trim() || item.name.length > 120 ||
          !Number.isSafeInteger(Number(item.quantity)) || Number(item.quantity) < 0 ||
          (item.expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(item.expiryDate)))) {
          throw new HttpError(400, "Home stock items need a name, non-negative whole-number quantity, and valid optional expiry date.");
        }
        current.homeStock = update.homeStock;
      }
      if (Array.isArray(update.taxDeductions)) current.taxDeductions = update.taxDeductions.slice(0, 5000);
      if (Array.isArray(update.accounts)) {
        const validAccounts = new Set(update.accounts.map((account) => account.id));
        if (update.accounts.length > 500 || update.accounts.some((account) =>
          !account.id || !String(account.name || "").trim() ||
          !["cash", "investment", "liability"].includes(account.kind) ||
          !["Partner A", "Partner B", "Joint"].includes(account.owner) ||
          !Number.isFinite(Number(account.balance)) || Number(account.balance) < 0 ||
          (account.assetLiquidity !== undefined && !["liquid", "illiquid"].includes(account.assetLiquidity)) ||
          (account.statementDate && !normalizeDate(account.statementDate)) ||
          (account.dueDate && !normalizeDate(account.dueDate)) ||
          (account.deadlineDate && !normalizeDate(account.deadlineDate)) ||
          (account.dueDay !== undefined && (!Number.isInteger(Number(account.dueDay)) || Number(account.dueDay) < 1 || Number(account.dueDay) > 31)) ||
          (account.paymentMethod && !["automatic", "manual"].includes(account.paymentMethod)) ||
          (account.noMinimumPayment !== undefined && typeof account.noMinimumPayment !== "boolean") ||
          (["statementBalance", "statementInterest", "statementFees"].some((key) => account[key] != null && (!Number.isFinite(Number(account[key])) || Number(account[key]) < 0))) ||
          (account.paidFromAccountId && !update.accounts.some((source) => source.id === account.paidFromAccountId && source.kind === "cash")) ||
          (account.contributionRoom !== undefined && (!Number.isFinite(Number(account.contributionRoom)) || Number(account.contributionRoom) < 0)) ||
          (account.kind === "liability" &&
            (account.apr !== undefined && account.apr !== null && !HouseholdMath.isNonNegativeDecimal(account.apr, 2) ||
              [account.minimumPayment, account.limit, account.startingBalance].some((value) => value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)))) ||
          (account.kind === "investment" && [account.acb].some((value) => value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)))
        ) || validAccounts.size !== update.accounts.length) {
          throw new HttpError(400, "Accounts need a unique ID, name, valid owner and type, and non-negative numeric balances.");
        }
        current.accounts = update.accounts;
      }
      if (Array.isArray(update.transactions)) {
        if (update.transactions.length > 20_000 || update.transactions.some((transaction) =>
          !transaction.id || !normalizeDate(transaction.date) ||
          !String(transaction.merchant || "").trim() ||
          !Number.isFinite(Number(transaction.amount)) || Number(transaction.amount) <= 0 ||
          !["income", "expense", "transfer"].includes(transaction.type) ||
          !["Partner A", "Partner B", "Joint"].includes(transaction.owner)
        )) {
          throw new HttpError(400, "Ledger entries need a date, description, positive amount, type, and valid owner.");
        }
        const priorTransactions = new Map(current.transactions.map((transaction) => [transaction.id, transaction]));
        for (const transaction of update.transactions) {
          const prior = priorTransactions.get(transaction.id);
          if (prior) Classification.recordTransactionClassificationChanges(
            current, prior, transaction, String(update.classificationChangeReason || "Updated in ledger"), user
          );
        }
        current.transactions = update.transactions;
      }
      if (update.debtPlanExtraMonthly !== undefined) {
        const extra = Number(update.debtPlanExtraMonthly);
        if (!Number.isFinite(extra) || extra < 0) throw new HttpError(400, "The snowball extra must be a non-negative amount.");
        current.debtPlanExtraMonthly = extra;
      }
      if (update.debtPlanMonthlyTarget !== undefined) {
        const target = Number(update.debtPlanMonthlyTarget);
        if (!Number.isFinite(target) || target < 0) throw new HttpError(400, "The monthly debt target must be a non-negative amount.");
        current.debtPlanMonthlyTarget = target;
      }
    });
    return json({ state: publicState(state) });
  }
  if (route === "transactions/import" && request.method === "POST") {
    const { state, value } = await mutateWithBody(request, (current, input) => {
      const account = input.account || {};
      const imported = parseImport(String(input.csv || ""), account);
      const owner = account.owner || "Joint";
      const name = account.name || "Imported account";
      const last4 = account.last4 || "";
      let linked = current.accounts.find((item) => item.owner === owner &&
        (item.name.toLowerCase() === name.toLowerCase() || (last4 && item.last4 === last4)));
      if (!linked) {
        linked = {
          id: randomBytes(16).toString("hex"),
          name,
          institution: "CSV import",
          kind: account.kind === "liability" ? "liability" : "cash",
          bucket: account.kind === "liability" ? undefined : "Liquid",
          accountType: account.kind === "liability" ? "Credit card" : "Chequing",
          owner,
          balance: 0,
          last4
        };
        current.accounts.push(linked);
      }
      const fingerprints = new Set(current.transactions.filter((transaction) =>
        transaction.source !== "receipt" && transaction.status !== "Superseded").map((transaction) =>
        `${transaction.date}|${Number(transaction.amount).toFixed(2)}|${transaction.last4 || ""}|${transaction.type}`));
      const fresh = imported.filter((transaction) => {
        const key = `${transaction.date}|${transaction.amount.toFixed(2)}|${last4}|${transaction.type}`;
        if (fingerprints.has(key)) return false;
        fingerprints.add(key);
        transaction.bankImported = true;
        transaction.source = "bank";
        return true;
      });
      for (const transaction of fresh) {
        const rule = current.merchantRules.find((candidate) => transaction.merchant.toLowerCase().includes(candidate.merchant.toLowerCase()));
        if (rule && transaction.type === "expense") transaction.category = rule.category;
        const answerRule = Classification.answerRules(current, transaction.merchant);
        if (transaction.type === "expense" && answerRule.category) { transaction.category = answerRule.category; transaction.categoryConfirmed = true; }
        if (transaction.type === "expense" && answerRule.classification) Object.assign(transaction, {
          classification: answerRule.classification, classificationConfidence: "high",
          classificationSource: "answer rule", classificationConfirmed: true
        });
        const importedAccount = current.accounts.find((candidate) => candidate.owner === transaction.owner &&
          (candidate.name.toLowerCase() === transaction.account.toLowerCase() || candidate.last4 === transaction.last4));
        if (transaction.type === "expense" && importedAccount?.kind === "liability") {
          transaction.balanceAppliedCents = moneyCents(transaction.amount);
          importedAccount.balance = (moneyCents(importedAccount.balance) + transaction.balanceAppliedCents) / 100;
        }
        if (transaction.category === "Debt repayment") {
          const description = transaction.merchant.toLowerCase();
          const debt = current.accounts.find((candidate) => candidate.kind === "liability" &&
            (description.includes(candidate.name.toLowerCase().split(" ")[0]) ||
             (candidate.accountType === "Car loan" && /car loan|auto loan/.test(description)) ||
             (candidate.accountType === "Credit card" && /visa|mastercard|credit card/.test(description))));
          if (debt) {
            debt.startingBalance ??= debt.balance;
            debt.balance = Math.max(0, moneyCents(debt.balance) - moneyCents(transaction.amount)) / 100;
          }
        }
        if (transaction.category === "Investment contribution") {
          const investment = current.accounts.find((candidate) => candidate.kind === "investment" &&
            transaction.merchant.toLowerCase().includes(candidate.accountType.toLowerCase()));
          if (investment) investment.balance = (moneyCents(investment.balance) + moneyCents(transaction.amount)) / 100;
        }
        reconcileExpected(current, transaction);
      }
      current.transactions.unshift(...fresh);
      return { imported: fresh.length, duplicates: imported.length - fresh.length };
    });
    return json({ ...value, state: publicState(state) });
  }
  if (route.startsWith("transactions/") && request.method === "PATCH") {
    const id = decodeURIComponent(route.slice("transactions/".length));
    const { state, value } = await mutateWithBody(request, (current, update) => {
      const transaction = current.transactions.find((item) => item.id === id);
      if (!transaction) throw new HttpError(404, "Transaction not found.");
      if (Array.isArray(update.itemUpdates)) {
        if (!String(update.reason || "").trim()) throw new HttpError(400, "Record a reason for changing an item classification or category.");
        try {
          Classification.applyClassificationUpdates(current, transaction, update.itemUpdates, { reason:update.reason, changedBy:user });
        } catch (error) {
          throw new HttpError(error.status || 400, error.message);
        }
      } else if (typeof update.category === "string") {
        Classification.recordClassificationChange(current, {
          target:transaction.id,targetName:transaction.merchant,field:"category",
          before:transaction.category,after:update.category.slice(0,60),
          reason:String(update.reason||"Category updated").trim(),changedBy:user
        });
        transaction.category = update.category.slice(0, 60);
      } else if (Array.isArray(update.itemCategories)) {
        const itemUpdates=update.itemCategories.map((category,index)=>({index,category,confirmed:true}));
        try {
          Classification.applyClassificationUpdates(current,transaction,itemUpdates,{reason:String(update.reason||"Category updated"),changedBy:user});
        } catch (error) {
          throw new HttpError(error.status || 400, error.message);
        }
      } else if (Array.isArray(update.splits)) {
        if ((current.groceryReceipts || []).some((receipt) => receipt.expenseTransactionId === transaction.id || receipt.id === transaction.receiptId)) {
          throw new HttpError(400, "This expense has line items. Change each item's category instead of splitting the whole total.");
        }
        const splits = update.splits.map((split) => ({ category: String(split.category).slice(0, 60), amount: Number(split.amount) }));
        if (splits.some((split) => !Number.isFinite(split.amount) || split.amount < 0) ||
            splits.reduce((sum, split) => sum + moneyCents(split.amount), 0) !== moneyCents(transaction.amount)) {
          throw new HttpError(400, "Split amounts must add up to the transaction total.");
        }
        transaction.splits = splits;
      }
    });
    return json({ state: publicState(state), ...value });
  }
  if (route.startsWith("transactions/") && request.method === "DELETE") {
    const id = decodeURIComponent(route.slice("transactions/".length));
    const { state } = await mutateState((current) => {
      const transaction = current.transactions.find((item) => item.id === id);
      if (!transaction) throw new HttpError(404, "Transaction not found.");
      if (transaction.note !== "CSV import" && transaction.manual !== true) {
        throw new HttpError(400, "Only an imported statement row or a hand-entered ledger row can be removed here.");
      }
      if (transaction.source === "receipt") {
        throw new HttpError(400, "Remove a receipt expense from its proof record so its line items are removed too.");
      }
      if (transaction.type === "transfer" && transaction.category === "Investment contribution" && transaction.manual) {
        const sourceAccount = current.accounts.find((account) => account.id === transaction.sourceAccountId);
        const targetAccount = current.accounts.find((account) => account.id === transaction.targetAccountId);
        const cents = moneyCents(transaction.amount);
        if (!sourceAccount || !targetAccount || sourceAccount.kind !== "cash" || targetAccount.kind !== "investment") {
          throw new HttpError(409, "Both linked accounts must exist before this contribution can be reversed.");
        }
        if (moneyCents(targetAccount.balance) < cents) {
          throw new HttpError(409, "The investment balance no longer contains the full contribution amount; update the balance before removing this record.");
        }
        sourceAccount.balance = (moneyCents(sourceAccount.balance) + cents) / 100;
        targetAccount.balance = (moneyCents(targetAccount.balance) - cents) / 100;
      } else if (Number.isSafeInteger(transaction.balanceAppliedCents) && transaction.balanceAppliedCents !== 0) {
        const account = current.accounts.find((item) => item.owner === transaction.owner &&
          (item.name === transaction.account || item.last4 === transaction.last4));
        if (account) account.balance = (moneyCents(account.balance) - transaction.balanceAppliedCents) / 100;
      }
      const linkedReceipt = (current.groceryReceipts || []).find((receipt) => receipt.matchedTransactionId === id);
      if (linkedReceipt) {
        linkedReceipt.matchedTransactionId = null;
        linkedReceipt.matchStatus = "pending";
        linkedReceipt.bankAmountCents = null;
        linkedReceipt.differenceCents = 0;
        linkedReceipt.differences = [];
      }
      current.transactions = current.transactions.filter((item) => item.id !== id);
    });
    return json({ ok: true, state: publicState(state) });
  }
  throw new HttpError(404, "API route not found.");
}

export async function handleApi(request) {
  const url = new URL(request.url);
  const route = (url.searchParams.get("route") || "").replace(/^\/+/, "");
  try {
    return await routeApi(request, route, currentUser(request));
  } catch (error) {
    const status = Number(error.status) || 500;
    if (status >= 500) console.error("Vercel API request failed:", error);
    return json({ error: error.message || "The request could not be completed." }, status);
  }
}
