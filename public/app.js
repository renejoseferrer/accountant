const app = document.getElementById("app");
const originalFetch = window.fetch.bind(window);
let workspaceWritesInFlight = 0;
let workspaceWriteRevision = 0;
window.fetch = (resource, options) => {
  const method = String(options?.method || "GET").toUpperCase();
  if (typeof resource !== "string" || !resource.startsWith("/api/") || ["GET", "HEAD", "OPTIONS"].includes(method)) {
    return originalFetch(resource, options);
  }
  workspaceWritesInFlight += 1;
  workspaceWriteRevision += 1;
  const finish = () => setTimeout(() => {
    workspaceWritesInFlight -= 1;
    workspaceWriteRevision += 1;
    if (liveRefreshDeferred) refreshWorkspace();
  }, 0);
  return originalFetch(resource, options).then((response) => {
    try { response.clone().arrayBuffer().then(finish, finish); }
    catch { finish(); }
    return response;
  }, (error) => { finish(); throw error; });
};
const navItems = [
  ["overview", "Overview", "⌂"],
  ["balance", "Balance Sheet", "◫"],
  ["ledger", "Smart Ledger", "≡"],
  ["budgeting", "Budgeting", "✦"],
  ["debts", "Debts", "↘"],
  ["investments", "Investments", "◉"],
  ["settings", "Settings", "⚙"]
];
const definitions = {
  Assets: ["What you own or control that has measurable value. Tracking assets shows the resources available to support your household.", "Total assets = liquid assets + investments + other assets", "Healthy: Review balances regularly"],
  Essentials: ["Necessary spending for basic food, housing, utilities, required transportation, childcare, and medicine. Tracking it helps estimate the household's minimum monthly needs.", "Essentials = groceries + housing and utilities + required transport + childcare + medical", "Keep needs separate from optional spending"],
  "Fun / Wants": ["Optional purchases and services beyond essential needs. Tracking wants makes it easier to see whether flexible spending is within the household plan.", "Fun / Wants = total expenses − Essentials", "Compare with your chosen monthly target"],
  "Debt Payoff": ["Money paid toward debt balances during the month. Card purchases remain expenses; paying the card is recorded separately as debt repayment.", "Debt Payoff = cleared debt repayments", "Compare with your chosen monthly target"],
  "General Savings": ["Money moved into cash savings for emergencies and near-term goals. These transfers are not household expenses.", "General Savings = cleared transfers to savings", "Compare with your chosen monthly target"],
  "Investments / Wealth": ["Money contributed to investment accounts for longer-term goals. Contributions are transfers between assets, not spending.", "Investments = cleared contributions to investment accounts", "Compare with your chosen monthly target"],
  "Liquid Assets": ["Cash and near-cash funds you can access quickly without selling a long-term investment.", "Liquid assets = chequing + savings + emergency cash", "Healthy: Keep an accessible emergency fund"],
  "Illiquid Assets": ["Assets that take time or effort to turn into cash, such as a home or certain investments.", "Illiquid assets = total assets − liquid assets", "Plan for access before relying on them"],
  Liabilities: ["Amounts your household owes, including credit cards and loans. A clear liability picture helps you plan repayments.", "Total liabilities = current liabilities + long-term liabilities", "Healthy: Know rates, balances, and due dates"],
  "Credit Card / Loan": ["A credit card is revolving borrowing; a loan is money repaid in scheduled payments. Tracking the balance, rate, and required minimum helps avoid missed payments and understand borrowing costs.", "Estimated monthly interest = balance × annual rate ÷ 12", "Healthy: Record the required minimum and due date"],
  "Total Liabilities": ["Amounts the household still owes across credit cards, loans, and other borrowing. Tracking the full total makes debt payoff and net-worth changes easier to understand.", "Total liabilities = sum of all outstanding debt balances", "Healthy: Keep every minimum payment and due date recorded"],
  "Current Liabilities": ["Near-term balances that need attention soon, such as credit-card statements and upcoming payments.", "Current liabilities = recorded credit-card statement balances", "Keep due dates visible"],
  "Long-Term Liabilities": ["Debts scheduled to be repaid over more than a year, such as a car loan or mortgage.", "Long-term liabilities = total liabilities − current liabilities", "Compare rates and amortization"],
  "Net Worth": ["The value left after subtracting everything owed from everything owned. It is a useful snapshot, not a measure of monthly cash.", "Net Worth = Total Assets − Total Liabilities", "Healthy: A sustained upward trend"],
  "Cash Flow": ["Money coming into and going out of your household over a period. Transfers between your own accounts are not income or spending.", "Cash flow = income − expenses", "Compare actuals with your plan"],
  "Gross vs. Net Income": ["Gross income is before tax and deductions; net income is the amount deposited after deductions. Budgets based on take-home pay are easier to reconcile.", "Net income = gross income − payroll deductions", "Use cleared deposits for actual cash flow"],
  "Fixed vs. Variable Expenses": ["Fixed expenses recur at a similar amount; variable expenses change with use or choice. Separating them helps identify what you can adjust.", "Total expenses = fixed expenses + variable expenses", "Review variable spending monthly"],
  "Liquidity Ratio / Emergency Runway": ["Estimates how many months your liquid funds could cover essential spending if income stopped.", "Emergency runway = liquid assets ÷ monthly essential expenses", "Healthy: Target is 3–6 months"],
  "Savings Rate": ["The share of income you keep or direct toward future goals. This estimate uses recorded actual income and expenses.", "Savings rate = (income − expenses) ÷ income × 100%", "A consistent rate matters more than a perfect month"],
  "Debt-to-Income Ratio": ["Compares monthly debt payments with monthly income. Lenders use versions of this ratio to assess borrowing capacity.", "Debt-to-income = monthly debt payments ÷ gross monthly income × 100%", "Lower is generally easier to manage"],
  "Debt-to-Asset Ratio": ["Shows what portion of recorded assets is financed by debt. It puts liabilities in context with what you own.", "Debt-to-asset = total liabilities ÷ total assets × 100%", "Lower means more assets are unencumbered"],
  Amortization: ["The planned schedule for paying down a loan through regular payments of principal and interest.", "Months remaining = recorded schedule, or balance ÷ monthly payment as a rough estimate", "Check whether extra payments reduce interest"],
  "Principal vs. Interest": ["Principal reduces the amount borrowed; interest is the cost of borrowing. Early loan payments often contain a larger interest share.", "Monthly payment = principal paid + interest charged", "Higher-rate debt costs more to carry"],
  "Cost Basis / ACB": ["Adjusted Cost Base (ACB) is the tracked tax cost of an investment, adjusted for purchases and certain distributions.", "ACB = purchase costs + eligible adjustments − amounts returned or disposed", "ACB tracking can matter for taxable accounts"],
  "Asset Allocation": ["How a portfolio is divided among investment types such as equities, bonds, ETFs, and cash.", "Allocation % = category market value ÷ portfolio market value × 100%", "Choose a mix suited to your timeline and risk"],
  Reconciliation: ["Matches an expected paycheck or bill with a real cleared transaction. A match updates the forecast without counting the same event twice.", "Match: within ±3 days and ±15% of expected amount", "Expected amounts are not current cash"],
  "Monthly Debt Paid": ["The amount directed to reducing debt during the month. Card purchases are expenses; paying the card balance is a transfer, not a second expense.", "Debt paid = cleared payments to debt accounts", "Compare with your configured debt target"],
  "Safe-to-Spend": ["A planning estimate of cash remaining after near-term bills due before the next payday. It is not a guarantee of affordability.", "Safe-to-spend = chequing cash − bills due before next payday", "Leave room for unrecorded spending"]
};
const categoryColors = ["#317f53", "#8db59a", "#c5dba8"];
function readPreference(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function markDemoRecords(book) {
  const demoIds={
    accounts:["checking-a","checking-j","hisa-b","checking-b","emergency-j","tfsa-a","rrsp-b","fhsa-b","visa-j","car-a"],
    transactions:["t1","t2","t3","t4","t5","t6","t7","t8","t9","t10","t11","t12","t13","t14","t15","t16"],
    schedule:["s1","s2","s3","s4","s5","s6","s7"],
    taxDeductions:["tax1","tax2"]
  };
  for(const [key,ids] of Object.entries(demoIds)){
    const records=book[key]||[];
    records.forEach(record=>{if(ids.includes(record.id))record._demo=true;});
  }
  const demoMerchants=["Loblaws","Metro Grocery","Shell","Netflix"];
  (book.merchantRules||[]).forEach(rule=>{if(demoMerchants.includes(rule.merchant))rule._demo=true;});
}
async function clearDemoRecords() {
  if(!window.confirm("Remove the built-in sample accounts, transactions, paydays, bills, tax receipts, and sample merchant rules? Your manually entered records and saved grocery receipts will stay."))return;
  for(const key of ["accounts","transactions","schedule","taxDeductions","merchantRules"]){
    state[key]=(state[key]||[]).filter(record=>!record._demo);
  }
  state.history=[];
  if(!await persist())return;
  render();showToast("Built-in sample records removed. Your manual entries were kept.");
}
let state;
let signedInUser = "";
let liveUiRevision = 0;
let liveFieldSnapshots = new WeakMap();
let liveRefreshInFlight = false;
let liveRefreshErrorReported = false;
let liveFilePickerOpen = false;
let liveRefreshDeferred = false;
let screen = "overview";
let budgetSubpage = "overview";
let debtSubpage = "overview";
const pageRoutes = {
  "/overview": ["overview", "overview"],
  "/balance-sheet": ["balance", "overview"],
  "/smart-ledger": ["ledger", "overview"],
  "/budgeting": ["budgeting", "overview"],
  "/budgeting/expenses": ["budgeting", "expenses"],
  "/budgeting/receipts": ["budgeting", "receipts"],
  "/debts": ["debts", "overview"],
  "/debts/credit-score": ["debts", "credit-score"],
  "/investments": ["investments", "overview"],
  "/settings": ["settings", "overview"]
};
function readPageRoute() {
  const path = location.pathname.replace(/\/+$/, "") || "/overview";
  const [nextScreen, subpage] = pageRoutes[path] || pageRoutes["/overview"];
  screen = nextScreen;
  if (screen === "budgeting") budgetSubpage = subpage;
  if (screen === "debts") debtSubpage = subpage;
}
function navigateTo(nextScreen, subpage = "overview") {
  const route = Object.entries(pageRoutes).find(([, value]) => value[0] === nextScreen && value[1] === subpage);
  if (!route) return;
  const changed = location.pathname !== route[0];
  if (location.pathname !== route[0]) history.pushState(null, "", route[0]);
  readPageRoute();
  render();
  if (changed) window.scrollTo(0, 0);
}
async function restoreRequest(step, input) {
  let response;
  try {
    response = await fetch(`/api/restore/${step}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  } catch {
    throw new Error(step === "confirm"
      ? "The connection was lost. The restore may have completed; refresh the book before trying again."
      : "Could not contact the server. Nothing was changed.");
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(step === "confirm"
      ? "The server response was unclear. The restore may have completed; refresh the book before trying again."
      : "Could not read the server response. Nothing was changed.");
  }
  if (!response.ok) throw new Error(result.error || (step === "confirm"
    ? "The server could not confirm the restore. Refresh the book before trying again."
    : "Could not check the backup. Nothing was changed."));
  return result;
}
function extractBackup(buffer) {
  const invalid = "This is not a valid complete Ferrer backup. Older records-only downloads cannot be restored.";
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.length < 22 || view.getUint32(bytes.length - 22, true) !== 0x06054b50 ||
      view.getUint16(bytes.length - 2, true) !== 0) throw new Error(invalid);
  let offset = 0;
  let backup;
  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    if (offset + 30 > bytes.length) throw new Error(invalid);
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const length = view.getUint32(offset + 18, true);
    const uncompressed = view.getUint32(offset + 22, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const start = offset + 30 + nameLength + extraLength;
    const end = start + length;
    if ((flags & 9) !== 0 || method !== 0 || length !== uncompressed || end > bytes.length - 22) throw new Error(invalid);
    const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    if (name === "backup.json") {
      if (backup) throw new Error(invalid);
      backup = bytes.subarray(start, end);
    }
    offset = end;
  }
  if (!backup || offset + 4 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) throw new Error(invalid);
  return backup;
}
readPageRoute();
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
window.addEventListener("popstate", () => { readPageRoute(); modal = ""; render(); window.scrollTo(0, 0); });
let view = readPreference("accountant-view", "Combined Household");
let jointShare = Math.min(100, Math.max(0, Number(readPreference("accountant-joint-share", "50")) || 0));
let learning = readPreference("accountant-learning", "true") !== "false";
let search = "";
let categoryFilter = "All categories";
let ledgerFilters = { kind:"All kinds", merchant:"All merchants", owner:"All owners", account:"All accounts" };
let modal = "";
let selectedPartner = "Partner A";
let profileNames = {};
let accountantPasscodeStatus = null;
let accountantStatusError = "";
let debtSort = "snowball";
let receiptDraft = null;
let receiptSubmissionId = null;
let receiptSaveInProgress = false;
let manualTransactionSaveInProgress = false;
let receiptAttachmentDraft = null;
let receiptTotalTouched = false;
let receiptSearch = "";
let classificationHistoryLimit = 50;
let forecastDays = 30;
let ledgerSort = { key: "date", direction: "desc" };
let plaidConfigured = false;
let plaidUnavailable = false;
let toastTimer;

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const displayName = (identity) => profileNames[identity] || identity;
function labelOwnerOptions(root) {
  root.querySelectorAll("select[name='owner'] option, #ownerFilter option, #viewSelect option").forEach((option) => {
    const value = option.value;
    if (value === "Partner A" || value === "Partner B") {
      option.value = value;
      option.textContent = displayName(value);
    } else if (value === "Partner A Only" || value === "Partner B Only") {
      option.value = value;
      option.textContent = `${displayName(value.slice(0, -5))} Only`;
    }
  });
}
function addAccountantOwnerChoice(form, selectors, initialOwner) {
  if (!form || signedInUser !== "Accountant") return;
  const selects = selectors.map((selector) => form.querySelector(selector)).filter(Boolean);
  if (!selects.length) return;
  const firstAccount = state.accounts.find((account) => account.id === selects[0].value);
  const owner = initialOwner || firstAccount?.owner || "Partner A";
  const row = document.createElement("div");
  row.className = "form-row";
  row.innerHTML = `<label for="recordOwner">Record owner</label><select class="select" id="recordOwner" name="recordOwner">${["Partner A", "Partner B", "Joint"].map((item) => `<option value="${item}" ${item === owner ? "selected" : ""}>${esc(displayName(item))}</option>`).join("")}</select><small>${form.id === "manualTransferForm" ? "Choose a source account for this owner; the destination may have a different owner." : "Choose accounts owned by this person or by Joint."}</small>`;
  form.prepend(row);
  const choice = row.querySelector("select");
  const updateAccounts = () => {
    selects.forEach((select) => {
      let placeholder = select.querySelector("option[value='']");
      if (!placeholder) {
        placeholder = new Option("Choose a matching account", "");
        select.prepend(placeholder);
      }
      for (const option of select.options) {
        if (!option.value) continue;
        const account = state.accounts.find((item) => item.id === option.value);
        option.hidden = option.disabled = !account || account.owner !== choice.value;
      }
      if (!select.selectedOptions.length || select.selectedOptions[0].disabled) select.value = "";
    });
  };
  choice.addEventListener("change", () => {
    updateAccounts();
    if (form.id === "receiptForm" && receiptDraft) {
      receiptDraft.owner = choice.value;
      receiptDraft.accountId = selects[0].value;
    }
  });
  if (form.id === "receiptForm") selects[0].addEventListener("change", () => {
    if (receiptDraft) receiptDraft.accountId = selects[0].value;
  });
  updateAccounts();
}
function accountantOwnerMatches(form, accountIds) {
  const owner = form.elements.namedItem("recordOwner")?.value;
  if (!owner) return true;
  if (accountIds.some((id) => !state.accounts.some((account) => account.id === id && account.owner === owner))) {
    showToast("Choose an account owned by the selected record owner.");
    return false;
  }
  return true;
}
const toCents = HouseholdMath.toCents;
const fromCents = (value) => value / 100;
const roundMoney = (value) => fromCents(toCents(value));
const sumMoney = (values) => fromCents(values.reduce((sum, value) => sum + toCents(value), 0));
const subtractMoney = (left, right) => fromCents(toCents(left) - toCents(right));
const roundedDivision = (numerator, denominator) => {
  const sign = numerator < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(numerator) + Math.floor(denominator / 2)) / denominator);
};
const amountCents = (record, key) => HouseholdMath.centsFor(record, key);
const sharedAmount = (value, owner) => fromCents(HouseholdMath.shareCents(toCents(value), owner, view, jointShare));
const percentLabel = (value) => `${Number(value || 0)}%`;
const cad = (value) => new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(roundMoney(value));
const pct = (value, decimals = 0) => `${Number(value || 0).toFixed(decimals)}%`;
function householdDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
const dateLabel = (value, opts = { month: "short", day: "numeric" }) => new Date(`${value}T12:00:00Z`).toLocaleDateString("en-CA", { ...opts, timeZone: "UTC" });
const householdTimestampLabel = (value) => new Date(new Date(value).getTime() - 6 * 60 * 60 * 1000).toLocaleString("en-CA", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" });
const projectedMonth = (months) => {
  const date = new Date(`${householdDate()}T12:00:00Z`);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  return new Intl.DateTimeFormat("en-CA", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
};
const dayDiff = (date) => Math.ceil((new Date(`${date}T12:00:00Z`) - new Date(`${householdDate()}T12:00:00Z`)) / 86400000);
const iconFor = (merchant) => ({ Loblaws: "▦", "Metro Grocery": "▦", "Visa payment": "↔", "Paycheque · Northstar Design": "↗", "e-Transfer · Partner A": "⇄", "Hydro One": "ϟ", Shell: "◉", Netflix: "▷", "Coffee Culture": "☕", "City Childcare Centre": "⌂", "Car loan payment": "↘" }[merchant] || String(merchant || "?").slice(0, 1).toUpperCase());
function nextOccurrence(dateValue, cadence) {
  const date = new Date(`${dateValue}T12:00:00Z`);
  if (cadence === "Bi-weekly") date.setUTCDate(date.getUTCDate() + 14);
  else if (cadence === "Semi-monthly") {
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    if (date.getUTCDate() < 15) date.setUTCDate(15);
    else if (date.getUTCDate() < lastDay) date.setUTCDate(lastDay);
    else { date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() + 1); date.setUTCDate(15); }
  }
  else {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + 1);
    date.setUTCDate(Math.min(day, new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()));
  }
  return date.toISOString().slice(0, 10);
}
function forecastOccurrences(days = 90) {
  const occurrences = [];
  for (const item of state.schedule) {
    if (item.active === false) continue;
    if (relevantOwner(item.owner) <= 0) continue;
    let date = item.date;
    let status = item.status;
    if (status === "Actual / Cleared" && dayDiff(date) < 0) {
      date = nextOccurrence(date, item.cadence);
      status = "Expected";
    } else {
      let skipped = 0;
      while (dayDiff(date) < 0 && skipped < 24) {
        date = nextOccurrence(date, item.cadence);
        skipped += 1;
      }
    }
    for (let count = 0; count < 24 && dayDiff(date) <= days; count += 1) {
      occurrences.push({ ...item, date, status });
      date = nextOccurrence(date, item.cadence);
      status = "Expected";
    }
  }
  return occurrences.sort((a,b)=>a.date.localeCompare(b.date));
}

function term(name, formulaValue, calcValue, options = {}) {
  const [definition, formula, benchmark] = definitions[name];
  const calculation = typeof calcValue === "function" ? calcValue() : calcValue;
  const label = options.label || name;
  const clickable = options.clickable ? " tabindex=\"0\" role=\"button\" aria-expanded=\"false\"" : " tabindex=\"0\"";
  return `<span class="term"${clickable} data-term="${esc(name)}"><span class="term-label">${esc(label)}</span><span class="term-info" aria-hidden="true">i</span><span class="popover" role="tooltip"><span class="popover-title">${esc(name)}</span><p>${esc(definition)}</p><div class="formula">${esc(formula)}</div><div class="your-calc">Your Calculation: ${esc(calculation || formulaValue || "Add account details to see this calculation.")}</div><span class="benchmark">${esc(benchmark)}</span></span></span>`;
}

function relevantOwner(owner) {
  if (view === "Combined Household") return 1;
  if (owner === view.replace(" Only", "")) return 1;
  return owner === "Joint" ? jointShare / 100 : 0;
}

function visibleAccounts(filter = () => true) {
  return state.accounts.filter(filter).map((account) => ({
    ...account,
    shownBalance: fromCents(HouseholdMath.shareCents(amountCents(account, "balance"), account.owner, view, jointShare)),
    shownLimit: fromCents(HouseholdMath.shareCents(amountCents(account, "limit"), account.owner, view, jointShare))
  })).filter((account) => relevantOwner(account.owner) > 0);
}
function visibleTransactions() {
  return state.transactions.filter((transaction) => transaction.status !== "Superseded" && relevantOwner(transaction.owner) > 0).map((transaction) => ({
    ...transaction,
    shownAmount: fromCents(HouseholdMath.shareCents(amountCents(transaction, "amount"), transaction.owner, view, jointShare))
  }));
}
function amount(accounts) { return sumMoney(accounts.map((account) => account.shownBalance)); }
function isRetailFinancing(account) {
  return /\bfairstone\b/i.test(`${account.name || ""} ${account.institution || ""}`);
}
function minimumPaymentInfo(account) {
  if(account.noMinimumPayment===true)return {amountCents:0,estimated:false,missing:false,noMinimum:true};
  const card=/credit card/i.test(account.accountType||"")&&!isRetailFinancing(account);
  const entered=[account.minimumPayment,account.monthlyPayment].find((value)=>value!==undefined&&value!==null&&value!=="");
  if(entered!==undefined&&Number(entered)>0)return {amountCents:toCents(entered),estimated:false,missing:false,noMinimum:false};
  const balanceCents=Math.max(0,amountCents(account,"balance"));
  if(card&&balanceCents>0){
    const rate=HouseholdMath.toBasisPoints(account.apr||"0");
    const statementCents=account.statementBalance==null?balanceCents:toCents(account.statementBalance);
    const monthlyInterest=roundedDivision(balanceCents*rate,120000);
    const billedInterest=account.statementInterest==null?monthlyInterest:toCents(account.statementInterest);
    const fees=account.statementFees==null?0:toCents(account.statementFees);
    const issuer=`${account.name||""} ${account.institution||""}`;
    if(/\brogers\b/i.test(issuer))return {amountCents:Math.max(toCents(10)+billedInterest+fees,roundedDivision(statementCents*2,100)),estimated:true,missing:false,noMinimum:false};
    if(/\b(pc\s*(financial|mastercard|money)|president'?s choice)\b/i.test(issuer))return {amountCents:Math.max(toCents(10),roundedDivision(statementCents*22,1000),billedInterest+fees+toCents(1)),estimated:true,missing:false,noMinimum:false};
    const onePercent=roundedDivision(balanceCents,100);
    const twoPercent=roundedDivision(balanceCents*2,100);
    return {amountCents:Math.max(monthlyInterest+onePercent,twoPercent,toCents(10)),estimated:true,missing:false,noMinimum:false};
  }
  return {amountCents:0,estimated:false,missing:Number(account.balance)>0,noMinimum:false};
}
function metrics() {
  const accounts = visibleAccounts();
  const assets = amount(accounts.filter((a) => a.kind !== "liability"));
  const liquid = amount(accounts.filter((a) => a.kind === "cash"));
  const investments = amount(accounts.filter((a) => a.kind === "investment"));
  const debt = amount(accounts.filter((a) => a.kind === "liability"));
  const tx = visibleTransactions().filter((t) => t.status === "Actual" && HouseholdMath.countsTowardSpending(t));
  const ledger = HouseholdMath.calculateLedger(state, view, jointShare);
  const income = fromCents(ledger.incomeCents);
  const expenses = fromCents(ledger.expenseCents);
  const essentials = fromCents(ledger.essentialsCents);
  const debtPaid = sumMoney(tx.filter((t) => t.category === "Debt repayment").map((t) => t.shownAmount));
  const invested = sumMoney(tx.filter((t) => t.category === "Investment contribution").map((t) => t.shownAmount));
  const generalSavings = sumMoney(tx.filter((t) => t.category === "General savings").map((t) => t.shownAmount));
  const basis = fromCents(accounts.filter((a) => a.kind === "investment").reduce((total, account) => total +
    HouseholdMath.shareCents(amountCents(account, "acb"), account.owner, view, jointShare), 0));
  const cadenceAmounts = (s, key) => {
    const amount = amountCents(s, key);
    if (s.cadence === "Bi-weekly") return roundedDivision(amount * 26, 12);
    if (s.cadence === "Semi-monthly") return amount * 2;
    return amount;
  };
  const grossMonthly = fromCents(state.schedule.filter((s) => s.type === "income").reduce((total, item) =>
    total + HouseholdMath.shareCents(cadenceAmounts(item, "grossAmount") || cadenceAmounts(item, "amount"), item.owner, view, jointShare), 0));
  const netMonthly = fromCents(state.schedule.filter((s) => s.type === "income").reduce((total, item) =>
    total + HouseholdMath.shareCents(cadenceAmounts(item, "amount"), item.owner, view, jointShare), 0));
  const liquidRatio = essentials ? liquid / essentials : 0;
  const savingsRate = income ? Math.max(0, subtractMoney(income, expenses) / income * 100) : 0;
  const liabilities = accounts.filter((account) => account.kind === "liability");
  const missingMinimums = liabilities.filter((account) => minimumPaymentInfo(account).missing);
  const monthlyDebtPayments = fromCents(liabilities.reduce((total, account) => {
    return total + HouseholdMath.shareCents(minimumPaymentInfo(account).amountCents, account.owner, view, jointShare);
  }, 0));
  const estimatedMinimums = liabilities.filter((account) => minimumPaymentInfo(account).estimated);
  const dti = grossMonthly ? monthlyDebtPayments / grossMonthly * 100 : 0;
  const nextPayday = state.schedule.filter((s) => s.type === "income" && s.status === "Expected" && dayDiff(s.date) >= 0).sort((a,b)=>a.date.localeCompare(b.date))[0];
  const daysUntilPayday = nextPayday ? dayDiff(nextPayday.date) : 14;
  const dueBeforePay = fromCents(state.schedule.filter((s) => s.type === "bill" && dayDiff(s.date) >= 0 && dayDiff(s.date) <= daysUntilPayday)
    .reduce((total, item) => total + HouseholdMath.shareCents(amountCents(item, "amount"), item.owner, view, jointShare), 0));
  const liquidChecking = amount(accounts.filter((a) => a.kind === "cash" && (a.bucket === "Chequing" || /chequing|checking/i.test(`${a.name} ${a.accountType || ""}`))));
  return { accounts, assets, liquid, liquidChecking, investments, debt, netWorth: subtractMoney(assets, debt), income, expenses, essentials, debtPaid, invested, generalSavings, basis, liquidRatio, savingsRate, dti, debtAsset: assets ? debt / assets * 100 : 0, grossMonthly, netMonthly, monthlyDebtPayments, missingMinimums, estimatedMinimums, dueBeforePay, safe: subtractMoney(liquidChecking, dueBeforePay), ledger };
}
function latestCreditScore() {
  const entries = (state.creditScoreHistory || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const thisMonth = householdDate().slice(0, 7);
  const latest = entries.find((entry) => entry.date.startsWith(thisMonth));
  const previous = entries.find((entry) => entry !== latest);
  if (latest) return { score: latest.score, date: latest.date, estimated: false, direction: previous ? (latest.score > previous.score ? "↑" : latest.score < previous.score ? "↓" : "→") : "—" };
  const cards = visibleAccounts((account) => account.kind === "liability" && /credit card/i.test(account.accountType || ""));
  if (!cards.length && !entries.length) return { score: "Not recorded", estimated: true, unavailable: true, direction: "", revolving: 0, limits: 0, utilization: 0, onTimePayments: 0 };
  const revolving = cards.reduce((sum, account) => sum + toCents(account.shownBalance), 0);
  const limits = cards.reduce((sum, account) => sum + toCents(sharedAmount(account.limit || 0, account.owner)), 0);
  const utilization = limits ? revolving / limits : 0;
  const onTimePayments = cards.filter((card) => {
    const key = String(card.name).split(/\s+/)[0].toLowerCase();
    const minimum = minimumPaymentInfo(card).amountCents;
    return state.transactions.some((transaction) =>
      transaction.type === "transfer" && transaction.category === "Debt repayment" &&
      transaction.status === "Actual" && transaction.date.startsWith(thisMonth) &&
      transaction.date <= (card.dueDate || `${thisMonth}-31`) &&
      `${transaction.merchant} ${transaction.note || ""}`.toLowerCase().includes(key) &&
      amountCents(transaction, "amount") >= minimum
    );
  }).length;
  const estimate = Math.max(300, Math.min(850, Math.round(760 - utilization * 200 + Math.min(onTimePayments, 10) * 2)));
  const baseline = previous?.score;
  return { score: estimate, date: householdDate(), estimated: true, direction: baseline ? (estimate > baseline ? "↑" : estimate < baseline ? "↓" : "→") : "Estimate", revolving, limits, utilization, onTimePayments };
}
function creditCardReminders(days = 30) {
  const today = householdDate();
  return state.accounts.filter((account)=>account.kind==="liability"&&/credit card/i.test(account.accountType||"")&&relevantOwner(account.owner)>0).flatMap((account)=>{
    const minimum=minimumPaymentInfo(account);
    const minimumAmount=fromCents(HouseholdMath.shareCents(minimum.amountCents,account.owner,view,jointShare));
    const minimumText=minimum.estimated?`≈ ${cad(minimumAmount)} estimated minimum`:minimum.noMinimum?"No minimum payment":`${cad(minimumAmount)} minimum`;
    return [
      account.statementDate ? { date:account.statementDate, leadDays:3, text:`${account.name}: pay a few days before the statement date to keep the reported balance low.` } : null,
      account.dueDate ? { date:account.dueDate, leadDays:3, text:`${account.name}: ${minimumText} is due soon.` } : null
    ].filter(Boolean).map((reminder)=>{
      const leadDate=(value)=>{const date=new Date(`${value}T12:00:00Z`);date.setUTCDate(date.getUTCDate()-reminder.leadDays);return date.toISOString().slice(0,10);};
      let date=reminder.date;
      let guard=0;
      while(leadDate(date)<today&&guard++<24)date=nextOccurrence(date,"Monthly");
      return { ...reminder,date:leadDate(date) };
    }).filter((reminder)=>dayDiff(reminder.date)>=0&&dayDiff(reminder.date)<=days);
  }).sort((a,b)=>a.date.localeCompare(b.date));
}
function transactionCategoryTotal(transaction, categories) {
  return fromCents(HouseholdMath.transactionCategoryCents(transaction, categories, view, jointShare));
}
const classifyCategories = HouseholdMath.CATEGORY_PLAN_CATEGORIES;
const essentialsCategories = new Set(["Housing", "Utilities", "Food", "Transportation", "Insurance", "Health & Personal Care", "Family & Childcare"]);
function normalizeClassText(value) { return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " "); }
function defaultMark(category) { return essentialsCategories.has(category) ? "Essentials" : "Wants"; }
function wantOwnerOptions(selected) {
  return ["Partner A", "Partner B", "Joint"].map((owner) =>
    `<option value="${owner}" ${owner === selected ? "selected" : ""}>${esc(owner === "Joint" ? "Shared" : displayName(owner))}</option>`).join("");
}
function wantOwnerSelect(transaction, item, index) {
  const owner = HouseholdMath.wantsOwner(state, transaction, item);
  return `<label class="want-owner-choice">Whose want? <select class="select saved-want-owner" data-transaction-id="${esc(transaction.id)}" data-index="${index === null ? "" : index}" data-item-name="${esc(index === null ? "" : item.name || "")}" data-previous="${esc(owner)}">${wantOwnerOptions(owner)}</select></label>`;
}
function bindSavedWantOwners(root) {
  root.querySelectorAll(".saved-want-owner").forEach((select) => select.addEventListener("change", async () => {
    const controls = [...root.querySelectorAll(".saved-want-owner")];
    controls.forEach((control) => { control.disabled = true; });
    try {
      const response = await fetch(`/api/want-owner/${encodeURIComponent(select.dataset.transactionId)}`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ index:select.dataset.index === "" ? null : Number(select.dataset.index),
          itemName:select.dataset.itemName, wantOwner:select.value })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save whose want this is.");
      state = result.state;
      select.dataset.previous = select.value;
      showToast("Want allowance updated.");
    } catch (error) {
      select.value = select.dataset.previous;
      showToast(error.message || "Could not save whose want this is.");
    } finally { controls.forEach((control) => { control.disabled = false; }); }
  }));
}
function suggestMark(merchant, name, category) {
  const merchantText = normalizeClassText(merchant);
  const itemText = normalizeClassText(name);
  const savedRules = (state.accountantAnswerRules || []).filter((rule) =>
    normalizeClassText(rule.merchant) === merchantText && normalizeClassText(rule.description) === itemText);
  if (savedRules.length) {
    const savedCategory = HouseholdMath.expenseCategory(savedRules.find((rule) => rule.field === "category")?.value || category || "Other");
    const savedMark = savedRules.find((rule) => rule.field === "classification")?.value;
    return { category: savedCategory, classification: savedMark || defaultMark(savedCategory),
      source: "answer rule", confidence: savedMark ? "high" : "medium" };
  }
  const fastFood = /\b(kfc|mcdonald|burger king|wendy|a w|taco bell|popeyes|subway|tim hortons|pizza hut|domino|fast food)\b/.test(merchantText);
  const rule = state.merchantRules.find((candidate) => merchantText.includes(normalizeClassText(candidate.merchant)));
  if (rule) return { category: fastFood ? "Food" : HouseholdMath.expenseCategory(rule.category), classification: fastFood ? "Wants" : rule.classification || defaultMark(HouseholdMath.expenseCategory(rule.category)), source: "merchant rule", confidence: "high" };
  if (fastFood || /\b(restaurant|cafe|coffee|takeout|dining|kfc)\b/.test(`${merchantText} ${normalizeClassText(category)}`)) {
    return { category: "Food", classification: "Wants", source: "merchant type", confidence: "high" };
  }
  const prior = allClassificationItems().find((item) =>
    item.transactionId &&
    normalizeClassText(item.merchant) === merchantText && itemText &&
    normalizeClassText(item.name) === itemText && item.category && item.classification);
  if (prior) return { category: HouseholdMath.expenseCategory(prior.category), classification: prior.classification, source: "same merchant history", confidence: "high" };
  if (/\b(candy|chocolate|soda|pop|chips|cookies|cake|ice cream|beer|wine|alcohol|treat|snack|dessert|toy|game|movie|entertainment|makeup|luxury)\b/.test(itemText)) {
    return { category: "Food", classification: "Wants", source: "item name", confidence: "high" };
  }
  if (/\b(milk|bread|egg|eggs|rice|vegetable|vegetables|fruit|apple|banana|potato|beans|oat|cereal|chicken|fish|meat|flour|pasta|formula)\b/.test(itemText)) {
    return { category: "Food", classification: "Essentials", source: "item name", confidence: "high" };
  }
  if (/cleaner|detergent|soap|paper towel|toilet paper/.test(itemText)) {
    return { category: "Housing", classification: "Essentials", source: "item name", confidence: "medium" };
  }
  if (category) return { category: HouseholdMath.expenseCategory(category), classification: defaultMark(HouseholdMath.expenseCategory(category)), source: "category default", confidence: "medium" };
  return { category: "Miscellaneous / Irregular", classification: "Wants", source: "needs owner review", confidence: "low" };
}
function allClassificationItems() {
  const items = [];
  const receiptTransactionIds = new Set();
  for (const receipt of state.groceryReceipts || []) {
    receiptTransactionIds.add(receipt.expenseTransactionId);
    for (const [index, item] of (receipt.items || []).entries()) {
      items.push({
        ...item, merchant: receipt.merchant, date: receipt.date, owner: receipt.owner,
        transactionId: receipt.expenseTransactionId, receiptId: receipt.id, index,
        amountCents: Number(item.lineTotalCents || 0), currentTransactionId: receipt.expenseTransactionId
      });
    }
  }
  for (const transaction of state.transactions || []) {
    if (transaction.type !== "expense" || transaction.status !== "Actual" || transaction.receiptMatchRole === "bank-record" ||
        receiptTransactionIds.has(transaction.id)) continue;
    if (transaction.splits?.length) {
      transaction.splits.forEach((split, index) => items.push({
        ...split, merchant: transaction.merchant, date: transaction.date, owner: transaction.owner,
        transactionId: transaction.id, index, amountCents: amountCents(split, "amount"),
        currentTransactionId: transaction.id
      }));
    } else {
      items.push({
        name: transaction.merchant, merchant: transaction.merchant, date: transaction.date,
        owner: transaction.owner, category: transaction.category, classification: transaction.classification,
        classificationConfirmed: transaction.classificationConfirmed,
        classificationConfidence: transaction.classificationConfidence,
        classificationSource: transaction.classificationSource, categoryConfirmed: transaction.categoryConfirmed,
        categoryNeedsReview: transaction.categoryNeedsReview,
        amountCents: amountCents(transaction, "amount"), transactionId: transaction.id,
        index: null, currentTransactionId: transaction.id
      });
    }
  }
  return items;
}
function needsClassificationReview(item) {
  return !["Essentials", "Wants"].includes(item.classification) ||
    item.classificationConfirmed !== true || item.classificationConfidence === "low";
}
function markLabel(value) { return value === "Essentials" ? "Essentials" : value === "Wants" ? "Wants" : "Unclassified"; }
function categoryLabel(value) { return HouseholdMath.expenseCategory(value); }
function classificationReviewMarkup() {
  const pending = allClassificationItems().filter(needsClassificationReview);
  const rows = pending.map((item, index) => `<label class="classification-review-row"><input type="checkbox" class="classification-select" data-transaction-id="${esc(item.transactionId)}" ${item.index === null ? "" : `data-item-index="${item.index}"`}><span><strong>${esc(item.name)}</strong><small>${esc(item.merchant)} · ${categoryLabel(item.category)} · ${cad(fromCents(item.amountCents))} · Suggestion: ${markLabel(item.classification)} (${esc(item.classificationSource || "review")})</small></span></label>`).join("");
  return sectionCard("Classification review", "Confirm suggestions, or select several items and apply a shared category and/or mark.", `${pending.length ? `<div class="classification-review-list">${rows}</div><div class="classification-bulk"><select class="select" id="bulkCategory"><option value="">Keep category</option>${classifyCategories.map((item) => `<option value="${esc(item)}">${esc(categoryLabel(item))}</option>`).join("")}</select><select class="select" id="bulkMark"><option value="">Keep mark</option><option>Essentials</option><option>Wants</option></select><input class="input" id="bulkReason" placeholder="Reason for changes" value="Confirmed classification suggestion"><button type="button" class="button primary" data-action="classification-bulk">Apply to selected</button></div>` : `<div class="empty-state">No items are waiting for classification review.</div>`}`);
}
function proposalChangeLabel(proposal) {
  const change = proposal.change || {};
  if (change.kind === "bill") {
    const bill = change.bill;
    const account = state.accounts.find((item) => item.id === bill.paidFromAccountId);
    return `Add monthly bill ${bill.name}: ${cad(bill.amount)}, starting ${bill.date}, paid from ${account?.name || "account unavailable"} · ${displayName(bill.owner)} · ${bill.paymentMethod} · ${bill.fixedVariable}`;
  }
  if (change.kind === "receipt-match") {
    const receipt = (state.groceryReceipts || []).find((item) => item.id === change.receiptId);
    return `Mark ${receipt?.merchant || "receipt"} (${receipt?.date || "date unavailable"}) matched to bank file`;
  }
  const transaction = state.transactions.find((item) => item.id === change.transactionId);
  const receipt = receiptForTransaction(transaction);
  const item = Number.isSafeInteger(change.index) ? receipt?.items?.[change.index] || transaction?.splits?.[change.index] : transaction;
  const name = item?.name || transaction?.merchant || "Expense no longer available";
  if (change.kind === "expense-amount") return `${name}: amount ${cad(transaction?.amount || 0)} → ${cad(fromCents(change.value))}${change.lineAmounts?.length ? ` · corrected lines: ${change.lineAmounts.map((amount) => cad(fromCents(amount))).join(", ")}` : ""}`;
  if (change.kind === "expense-date") return `${name}: date ${transaction?.date || "unknown"} → ${change.value}`;
  return `${name}: ${change.kind === "classification" ? "Needs / Wants" : "category"} ${item?.[change.kind] || "not set"} → ${change.value}`;
}
function accountantMessagesMarkup() {
  const messages = (state.accountantMessages || []).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const options = allClassificationItems().filter((item) => item.amountCents > 0).map((item) =>
    `<option value="${esc(JSON.stringify({ transactionId: item.transactionId, index: item.index }))}">${esc(item.merchant)} · ${esc(item.name)} · ${cad(fromCents(item.amountCents))}</option>`).join("");
  return sectionCard("Accountant Messages", "Notes and follow-ups from your accountant.", `
    ${signedInUser === "Accountant" ? `<div class="modal-actions"><button class="button small" data-action="message-add">+ Post message</button><button class="button small" data-action="proposal-add">+ Propose change</button></div>` : ""}
    <button class="button small" data-action="copy-accountant-summary">Copy summary for your accountant</button>
    <h3>Proposals</h3>${(state.accountantProposals || []).map((proposal) => `<article class="flag-card"><div><strong>${esc(proposal.description)}</strong><small>${householdTimestampLabel(proposal.createdAt)} · ${esc(displayName(proposal.author))}</small><p>${esc(proposalChangeLabel(proposal))}</p></div>${signedInUser !== "Accountant" ? `<div class="flag-action"><button class="button small primary" data-action="proposal-approve" data-id="${esc(proposal.id)}">Approve</button><button class="button small" data-action="proposal-decline" data-id="${esc(proposal.id)}">Decline</button></div>` : ""}</article>`).join("") || `<div class="empty-state">No proposals awaiting a decision.</div>`}
    <h3>Messages</h3>
    ${messages.map((message) => {
      const transaction = state.transactions.find((item) => item.id === message.transactionId);
      const flagId = `manual:${message.id}`;
      const status = state.accountantFlags?.[flagId]?.status || "open";
      return `<article class="flag-card"><div><strong>${esc(message.title)}</strong><small>${householdTimestampLabel(message.createdAt)} · ${esc(displayName(message.author))}${message.kind === "flag" ? ` · Flag ${esc(status)}${transaction ? ` · ${esc(transaction.merchant)} · ${dateLabel(transaction.date)} · ${cad(transaction.amount)}` : " · Record no longer available"}` : ""}</small><p>${esc(message.body)}</p></div>${signedInUser === "Accountant" ? `<div class="flag-action">${message.kind === "flag" ? `<button class="button small" data-action="flag-status" data-flag-id="${esc(flagId)}" data-status="${status === "open" ? "dealt with" : "open"}">${status === "open" ? "Mark dealt with" : "Reopen"}</button>` : ""}<button class="button small" data-action="message-edit" data-message-id="${esc(message.id)}">Edit</button><button class="button small" data-action="message-delete-ask" data-message-id="${esc(message.id)}">Delete</button></div>` : ""}</article>`;
    }).join("") || `<div class="empty-state">No accountant messages yet.</div>`}
    <form id="returnTaskForm" class="classification-bulk"><label>Expense item <select class="select" name="item" required><option value="">Choose an expense item</option>${options}</select></label><label>Return by <input class="input" type="date" name="returnBy"></label><button class="button small primary" type="submit">Add a task</button></form>
    ${returnTasksMarkup()}`);
}
function stockMarkup() {
  const rows = (state.homeStock || []).map((item) => `<div class="metric-row"><span><strong>${esc(item.name)}</strong><small>${Number(item.quantity)} at home${item.expiryDate ? ` · expires ${dateLabel(item.expiryDate)}` : ""}</small></span><button class="button small" data-action="stock-delete" data-stock-id="${esc(item.id)}">Remove</button></div>`).join("");
  return sectionCard("Home stock", "A simple household list used to flag items already in stock or nearing expiry.", `<form id="homeStockForm" class="classification-bulk"><input class="input" name="name" maxlength="120" placeholder="Item name" required><input class="input" name="quantity" type="number" min="0" step="1" value="1" required><input class="input" name="expiryDate" type="date" aria-label="Optional expiry date"><button class="button primary">Add to stock</button></form><div class="metric-list">${rows || `<p class="muted">No home stock items yet.</p>`}</div>`);
}
function returnTasksMarkup() {
  const tasks = state.returnTasks || [];
  const open = tasks.filter((task) => task.status === "open");
  const completed = tasks.filter((task) => task.status !== "open").slice(0, 8);
  return sectionCard("Consider return tasks", "Open reminders stay here and on Overview until returned, kept, or dismissed.", `${open.length
    ? `<div class="flag-list">${open.map((task) => `<article class="flag-card"><div><strong>${esc(task.itemName)}</strong><small>${esc(task.merchant)} · ${cad(fromCents(task.amountCents))}${task.returnBy ? ` · Return by ${dateLabel(task.returnBy)}` : ""}${task.returnBy && dayDiff(task.returnBy) < 0 ? ` · <span class="overdue">Overdue</span>` : ""}</small></div><div class="flag-action"><label>Return by <input class="input task-return-by" type="date" value="${esc(task.returnBy || "")}"></label><button class="button small" data-action="return-task-edit" data-task-id="${esc(task.id)}">Save date</button><input class="input kept-reason" data-task-id="${esc(task.id)}" placeholder="Reason if kept"><button class="button small primary" data-action="return-task-finish" data-task-id="${esc(task.id)}" data-status="Returned">Returned</button><button class="button small" data-action="return-task-finish" data-task-id="${esc(task.id)}" data-status="Kept">Kept</button><button class="button small" data-action="return-task-finish" data-task-id="${esc(task.id)}" data-status="Dismissed">Dismiss</button><button class="button small" data-action="return-task-delete" data-task-id="${esc(task.id)}">Delete task</button></div></article>`).join("")}</div>`
    : `<div class="empty-state">No open return reminders.</div>`}${completed.map((task) => `<div class="metric-row flag-card"><span>${esc(task.itemName)} · ${esc(task.status)}${task.keptReason ? ` — ${esc(task.keptReason)}` : ""}</span><small>${cad(fromCents(task.amountCents))}</small><button class="button small" data-action="return-task-delete" data-task-id="${esc(task.id)}">Delete task</button></div>`).join("")}`);
}
function classificationChangesMarkup() {
  const changes = (state.classificationChanges || []).slice().sort((left, right) =>
    String(right.changedAt || "").localeCompare(String(left.changedAt || "")));
  const visible = changes.slice(0, classificationHistoryLimit);
  return sectionCard("Changes by your accountant", "All recorded changes, with timestamps and the profile that made them.", changes.length
    ? `<div class="metric-list">${visible.map((change) => `<div class="metric-row"><span><strong>${esc(change.targetName)}</strong><small>${esc(change.field)}: ${esc(change.from)} → ${esc(change.to)} · ${esc(change.reason)}</small></span><small>${householdTimestampLabel(change.changedAt)} · ${esc(displayName(change.changedBy))}</small></div>`).join("")}</div>${visible.length < changes.length ? `<button type="button" class="button small" data-action="history-show-more">Show more changes (${changes.length - visible.length} remaining)</button>` : ""}`
    : `<div class="empty-state">No classification changes recorded.</div>`);
}

function loginMarkup() {
  app.innerHTML = `<main class="login-screen"><section class="login-art"><div class="login-brand"><img class="login-crest" src="/images/ferrer-crest.webp" alt="R&J Ferrer Accounting & Finance crest"><div class="login-brand-name">Ferrer Accounting &amp; Finance</div><div class="login-brand-tagline">Every cent accounted for</div></div><div class="login-copy"><div class="eyebrow" style="color:#b4d7bf">Your household, in balance</div><h1>Money decisions feel better when you're in sync.</h1><p>A shared, private workspace to understand your cash flow, build wealth, and make the next decision with confidence.</p></div><div class="login-art-foot">Built for two. Grounded in your real numbers.</div></section><section class="login-form-wrap"><form class="login-form" id="loginForm"><div class="login-brand login-form-brand"><img class="login-crest" src="/images/ferrer-crest.webp" alt="R&J Ferrer Accounting & Finance crest"><div class="login-brand-name">Ferrer Accounting &amp; Finance</div><div class="login-brand-tagline">Every cent accounted for</div></div><h2>Welcome to your workspace</h2><p>Sign in as either household partner to get started.</p><div class="partner-choice"><button type="button" class="partner-option ${selectedPartner === "Partner A" ? "selected" : ""}" data-partner="Partner A"><strong>Partner A</strong><span>Personal view + household</span></button><button type="button" class="partner-option ${selectedPartner === "Partner B" ? "selected" : ""}" data-partner="Partner B"><strong>Partner B</strong><span>Personal view + household</span></button></div><div class="form-row"><label for="passcode">Workspace passcode</label><input class="input" type="password" id="passcode" inputmode="text" autocomplete="current-password" required></div><button class="button primary" type="submit">Open household workspace <span aria-hidden="true">→</span></button><div class="login-help">Enter the passcode supplied by the workspace owner.</div><div id="loginError" class="login-help" style="color:#bd4d46"></div></form></section></main>`;
  app.querySelector(".partner-choice").insertAdjacentHTML("beforeend", `<button type="button" class="partner-option ${selectedPartner === "Accountant" ? "selected" : ""}" data-partner="Accountant"><strong>Accountant</strong><span>Full household access</span></button>`);
  app.querySelectorAll("[data-partner]").forEach((button) => { button.querySelector("strong").textContent = displayName(button.dataset.partner); });
  app.querySelector("#loginForm > p").textContent = `Choose ${displayName("Partner A")}, ${displayName("Partner B")}, or Accountant.`;
  if (selectedPartner === "Accountant") {
    app.querySelector("label[for='passcode']").textContent = "Accountant passcode";
    const help = app.querySelector(".login-help");
    help.textContent = accountantStatusError || (accountantPasscodeStatus === null
      ? "Checking whether an Accountant passcode has been set..."
      : accountantPasscodeStatus
        ? "Enter the Accountant passcode set in Settings."
        : "No Accountant passcode has been set yet. A signed-in partner must set it first in Settings.");
    help.setAttribute("role", "status");
    if (accountantPasscodeStatus === false || accountantStatusError) help.className = "notice";
    app.querySelector("#passcode").closest(".form-row").insertAdjacentElement("afterend", help);
    app.querySelector("#loginForm button[type='submit']").disabled = accountantPasscodeStatus !== true;
  }
  app.querySelectorAll("[data-partner]").forEach((button) => button.addEventListener("click", async () => {
    selectedPartner = button.dataset.partner;
    accountantPasscodeStatus = null;
    accountantStatusError = "";
    loginMarkup();
    if (selectedPartner !== "Accountant") return;
    try {
      const response = await fetch("/api/accountant/status");
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not check the Accountant passcode.");
      accountantPasscodeStatus = result.passcodeSet === true;
    } catch (error) {
      accountantStatusError = error.message || "Could not check the Accountant passcode.";
    }
    if (selectedPartner === "Accountant") loginMarkup();
  }));
  app.querySelector("#loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const response = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partner: selectedPartner, passcode: app.querySelector("#passcode").value }) });
    const result = await response.json();
    if (!response.ok) { app.querySelector("#loginError").textContent = result.error; return; }
    signedInUser = result.user;
    await loadState();
  });
}

function shellMarkup() {
  const active = navItems.find((item) => item[0] === screen);
  return `<div class="app-shell ${learning ? "" : "learning-off"}"><aside class="sidebar" id="sidebar"><div class="brand"><img class="brand-mark" src="/icons/ferrer-shield-192.png" alt=""><div><div class="brand-name">Ferrer Accounting &amp; Finance</div><div class="brand-subtitle">Every cent accounted for</div></div></div><div class="nav-label">Your finances</div><nav class="nav-list">${navItems.map(([id, label, icon]) => `<button class="nav-link ${screen === id ? "active" : ""}" data-screen="${id}"><span class="nav-icon">${icon}</span>${label}</button>`).join("")}</nav><div class="sidebar-bottom"><div class="user-chip"><span class="avatar">${signedInUser.slice(-1)}</span><div class="user-meta"><div class="user-name">${esc(displayName(signedInUser))}</div><div class="user-home">${esc(state.household)}</div></div><button class="button small" data-action="logout" title="Sign out">↗</button></div></div></aside><main class="main-area"><header class="topbar"><div class="crumbs"><button class="mobile-menu" data-action="menu" aria-label="Open menu">☰</button><span>Workspace</span><span>›</span><strong>${esc(active[1])}</strong></div><div class="topbar-right"><button class="learn-toggle ${learning ? "on" : ""}" data-action="learning"><span>Learning underlines</span><span class="toggle-track"></span></button><select class="view-select" id="viewSelect" aria-label="Choose financial view">${["Combined Household", "Partner A Only", "Partner B Only"].map((item) => `<option ${view === item ? "selected" : ""}>${item}</option>`).join("")}</select></div></header><div class="content" id="pageContent"></div></main></div>${modal ? modalMarkup() : ""}`;
}

function pageHeading(eyebrow, title, subtitle, actions = "") {
  return `<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p class="subtitle">${subtitle}</p></div><div class="heading-actions">${actions}</div></div>`;
}
function cardTitle(title) {
  if (title.toLowerCase() === "how the snowball rolls") return "How the Snowball Rolls";
  return title.replace(/(^|[\s/–—-])([a-z])/g, (_, boundary, letter) => boundary + letter.toUpperCase());
}
function statCard(label, value, note, symbol, live, tone = "") {
  const labelMarkup = definitions[label] ? term(label, "", live, { label: cardTitle(label) }) : esc(cardTitle(label));
  return `<article class="card stat-card"><div class="stat-top"><span>${labelMarkup}</span><span class="stat-symbol">${symbol}</span></div><div class="stat-value ${tone}">${value}</div><div class="stat-foot">${note}</div></article>`;
}
function sectionCard(title, subtitle, body, extra = "") {
  return `<section class="card section-card"><div class="section-title-row"><div><h2>${esc(cardTitle(title))}</h2>${subtitle ? `<p class="muted" style="font-size:11px;margin:5px 0 0">${subtitle}</p>` : ""}</div>${extra}</div><div class="section-body">${body}</div></section>`;
}
function chartMarkup(value = metrics().netWorth) {
  const history = state.history;
  if (!history.length) return `<div class="empty-state">No net worth history recorded yet.</div>`;
  const max = Math.max(...history.map((item) => item.netWorth), value) * 1.09;
  const min = Math.min(...history.map((item) => item.netWorth), value) * .91;
  const entries = [...history, { month: "Now", netWorth: value }];
  const points = entries.map((item, index, list) => {
    const x = index / (list.length - 1) * 94 + 3;
    const y = 87 - (item.netWorth - min) / (max - min || 1) * 72;
    return { x, y, item };
  });
  const path = points.map(({ x, y }, i) => `${i ? "L" : "M"}${x},${y}`).join(" ");
  const area = `${path} L97,95 L3,95 Z`;
  return `<div class="chart-wrap"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Net worth trend, six-month history"><defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#57a36c" stop-opacity=".2"/><stop offset="1" stop-color="#57a36c" stop-opacity="0"/></linearGradient></defs><line x1="0" y1="15" x2="100" y2="15" class="chart-gridline"/><line x1="0" y1="48" x2="100" y2="48" class="chart-gridline"/><line x1="0" y1="81" x2="100" y2="81" class="chart-gridline"/><path d="${area}" class="chart-area"/><path d="${path}" class="chart-path"/>${points.map(({ x, y, item }) => `<circle cx="${x}" cy="${y}" r="1.5" class="chart-point"><title>${esc(item.month)}: ${cad(item.netWorth)}</title></circle>`).join("")}</svg></div><div class="chart-labels">${entries.map((item) => `<span title="${cad(item.netWorth)}">${esc(item.month)}<small>${cad(item.netWorth)}</small></span>`).join("")}</div><div class="chart-legend"><span class="legend-dot"></span> Household net worth</div>`;
}
function ownerBreakdown() {
  const owners = ["Partner A", "Partner B", "Joint"];
  const total = metrics().assets || 1;
  const rows = owners.map((owner) => {
    const assets = amount(visibleAccounts((account) => account.kind !== "liability" && account.owner === owner));
    const share = assets / total * 100;
    return { owner, assets, share };
  });
  return `<div class="asset-total">${cad(metrics().assets)}<small>Total assets across selected view</small></div><div class="stacked-bar">${rows.map((row, i) => `<span title="${esc(displayName(row.owner))}: ${cad(row.assets)}" style="width:${row.share}%;background:${categoryColors[i]}"></span>`).join("")}</div><div class="owner-list">${rows.map((row, i) => `<div class="owner-row"><span class="owner-dot" style="background:${categoryColors[i]}"></span><span>${esc(displayName(row.owner))}</span><strong>${cad(row.assets)}</strong></div>`).join("")}</div>`;
}
function transactionRow(t) {
  const signed = t.type === "income" ? "+" : t.type === "expense" ? "−" : "";
  const badge = t.type === "transfer" ? `<span class="pill">${esc(t.category === "Debt repayment" ? "Debt Repayment · neutral" : ["Investment contribution", "General savings"].includes(t.category) ? "Savings & Investments · neutral" : t.category === "Card credit" ? "Card credit · neutral" : "Internal transfer · neutral")}</span>` : t.type === "income" ? `<span class="pill green">Income</span>` : Array.isArray(t.splits) && t.splits.length ? `<span class="pill">${esc([...new Set(t.splits.map((split)=>categoryLabel(split.category)))].join(" + "))}</span>` : `<span class="pill">${esc(categoryLabel(t.category))}</span>`;
  const linkedReceipt = receiptForTransaction(t);
  const receiptAction = linkedReceipt ? `<button class="table-action" type="button" data-view-receipt="${esc(linkedReceipt.id)}">Items / proof</button>` : "";
  const wantAction = !linkedReceipt && t.type === "expense" && t.status === "Actual" &&
    (t.splits?.length ? t.splits.some((item) => item.classification === "Wants") : t.classification === "Wants")
    ? `<button class="table-action" type="button" data-action="want-owner-edit" data-transaction-id="${esc(t.id)}">Whose want?</button>` : "";
  const review = "";
  const classified=allClassificationItems().filter((item)=>item.transactionId===t.id);
  const essentialsCents=classified.filter((item)=>item.classification==="Essentials").reduce((sum,item)=>sum+item.amountCents,0);
  const wantsCents=classified.filter((item)=>item.classification==="Wants").reduce((sum,item)=>sum+item.amountCents,0);
  const classSummary=classified.length?`<small class="classification-row-summary">${cad(fromCents(essentialsCents))} Essentials · ${cad(fromCents(wantsCents))} Wants</small>`:"";
  const payShares=t.payAllocationCents?`<small class="classification-row-summary">Pay assigned: ${Object.entries(t.payAllocationCents).map(([share,cents])=>`${esc(share)} ${cad(fromCents(HouseholdMath.shareCents(cents,t.owner,view,jointShare)))}`).join(" · ")}</small>`:"";
  const importRemove = t.note === "CSV import" ? `<button type="button" class="table-action" data-action="import-delete" data-transaction-id="${esc(t.id)}">Remove import</button>` : "";
  const manualActions = t.manualTransfer === true
    ? `<button type="button" class="table-action" data-edit-transfer="${esc(t.id)}">Edit</button><button type="button" class="table-action" data-action="transaction-delete" data-transaction-id="${esc(t.id)}">Remove</button>`
    : t.manual && t.type === "transfer" && t.category === "Debt repayment"
    ? `<button type="button" class="table-action" data-edit-transaction="${esc(t.id)}">Edit</button><button type="button" class="table-action" data-action="transaction-delete" data-transaction-id="${esc(t.id)}">Remove</button>`
    : t.manual && t.type === "transfer" && t.category === "Investment contribution"
    ? `<button type="button" class="table-action" data-action="transaction-delete" data-transaction-id="${esc(t.id)}">Remove</button>`
    : t.manual && t.type !== "transfer"
      ? `<button type="button" class="table-action" data-edit-transaction="${esc(t.id)}">Edit</button>${t.type==="income"?`<button type="button" class="table-action" data-action="transaction-delete" data-transaction-id="${esc(t.id)}">Remove</button>`:""}`
      : "";
  return `<tr><td data-label="Date">${dateLabel(t.date)}</td><td data-label="Merchant"><div class="merchant-cell"><span class="merchant-icon">${esc(iconFor(t.merchant))}</span><span>${esc(t.merchant)}${t.mcc ? `<small class="muted" style="display:block;font-weight:400;margin-top:3px">MCC ${esc(t.mcc)}</small>` : ""}${classSummary}${payShares}</span></div></td><td data-label="Category">${badge} ${review}</td><td data-label="Owner">${esc(displayName(t.owner))}</td><td data-label="Account">${esc(t.account)}</td><td data-label="Amount" class="amount">${signed}${cad(t.shownAmount ?? t.amount, 2)}</td><td data-label="Actions"><div class="action-row">${manualActions}${receiptAction}${wantAction}<button type="button" class="table-action" data-split="${esc(t.id)}">Split</button>${importRemove}</div></td></tr>`;
}
function allocatePayCents(amountValueCents) {
  const shares = PAY_ALLOCATION_FIELDS.map(([label, category]) => {
    const target = Number(state.budget.find((item) => item.category === category)?.target ?? 0);
    return [label, HouseholdMath.toBasisPoints(String(target))];
  });
  const amounts = HouseholdMath.allocateBasisPointCents(amountValueCents, shares.map(([, basisPoints]) => basisPoints));
  return Object.fromEntries(shares.map(([label], index) => [label, amounts[index]]));
}
const PAY_ALLOCATION_FIELDS = [
  ["Needs", "Essentials", "splitNeeds"],
  ["Wants", "Fun / Wants", "splitWants"],
  ["Debt Repayment", "Debt Payoff", "splitDebt"],
  ["Savings", "General Savings", "splitSavings"],
  ["Investments", "Investments / Wealth", "splitInvestments"]
];
function recentTransactions(limit = 5, filter = () => true) {
  const rows = visibleTransactions().filter(filter).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
  if (!rows.length) return `<tr><td colspan="7" class="empty-state">No transactions match this view.</td></tr>`;
  return rows.map(transactionRow).join("");
}
function tableHeader(headers) {
  return `<thead><tr>${headers.map((header) => `<th${["Amount", "Balance"].includes(header) ? ' class="amount-heading"' : ""}>${definitions[header] ? term(header, "", `${esc(header)} values are shown in the active household view.`) : esc(header)}</th>`).join("")}</tr></thead>`;
}
function ledgerTableHeader(headers) {
  const keys = ["date", "merchant", "category", "owner", "account", "amount", null];
  return `<thead><tr>${headers.map((header, index) => {
    const key = keys[index];
    if (!key) return `<th>${esc(header)}</th>`;
    const direction = ledgerSort.key === key ? ledgerSort.direction : "";
    const icon = direction === "asc" ? " ↑" : direction === "desc" ? " ↓" : "";
    const label = definitions[header] ? `<span class="term-label">${esc(header)}</span>` : esc(header);
      const info = definitions[header] ? `<span class="term" tabindex="0" data-term="${esc(header)}"><span class="term-info" aria-label="Learn about ${esc(header)}">i</span><span class="popover" role="tooltip"><span class="popover-title">${esc(header)}</span><p>${esc(definitions[header][0])}</p><div class="formula">${esc(definitions[header][1])}</div><div class="your-calc">Your Calculation: ${esc(header)} is calculated from the selected view's recorded transactions.</div><span class="benchmark">${esc(definitions[header][2])}</span></span></span>` : "";
    return `<th${key === "amount" ? ' class="amount-heading"' : ""}><button class="sort-header" type="button" data-sort="${key}" aria-label="Sort by ${esc(header)}">${label}${icon}</button>${info}</th>`;
  }).join("")}</tr></thead>`;
}
function ratioCard(title, value, note, calculation) {
  return `<div class="ratio-box"><div class="ratio-title">${term(title, "", calculation)}</div><div class="ratio-number">${value}</div><div class="ratio-note">${note}</div></div>`;
}
function monthlyBudgetTransactions() {
  const today = householdDate();
  const monthStart = `${today.slice(0, 7)}-01`;
  return visibleTransactions().filter((transaction) => transaction.status === "Actual" &&
    HouseholdMath.countsTowardSpending(transaction) && transaction.date >= monthStart && transaction.date <= today);
}
function monthlyBudgetIncomeCents(transactions) {
  return transactions.filter((transaction) => transaction.type === "income").reduce((total, transaction) =>
    total + HouseholdMath.shareCents(amountCents(transaction, "amount"), transaction.owner, view, jointShare), 0);
}
function budgetMarkup() {
  const now = new Date(`${householdDate()}T12:00:00Z`);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const elapsedDays = now.getUTCDate();
  const monthLabel = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "short" }).format(now);
  const actuals = monthlyBudgetTransactions();
  const basisCents = monthlyBudgetIncomeCents(actuals);
  const sharedCents = (transaction) => HouseholdMath.shareCents(amountCents(transaction, "amount"), transaction.owner, view, jointShare);
  const expenseCents = actuals.filter((transaction) => transaction.type === "expense")
    .reduce((total, transaction) => total + HouseholdMath.transactionNetExpenseCents(transaction, view, jointShare), 0);
  const essentialsCents = actuals.filter((transaction) => transaction.type === "expense")
    .reduce((total, transaction) => total + HouseholdMath.transactionClassificationCents(transaction, "Essentials", view, jointShare), 0);
  const wantsCents = actuals.filter((transaction) => transaction.type === "expense")
    .reduce((total, transaction) => total + HouseholdMath.transactionClassificationCents(transaction, "Wants", view, jointShare), 0);
  const actualCentsByCategory = {
    Essentials: essentialsCents,
    "Fun / Wants": wantsCents + Math.max(0, expenseCents - essentialsCents - wantsCents),
    "Debt Payoff": actuals.filter((transaction) => transaction.category === "Debt repayment")
      .reduce((total, transaction) => total + sharedCents(transaction), 0),
    "General Savings": actuals.filter((transaction) => transaction.type === "transfer" && transaction.category === "General savings")
      .reduce((total, transaction) => total + sharedCents(transaction), 0),
    "Investments / Wealth": actuals.filter((transaction) => transaction.type === "transfer" && transaction.category === "Investment contribution")
      .reduce((total, transaction) => total + sharedCents(transaction), 0)
  };
  const plan = HouseholdMath.calculateBudgetPlan(state.budget, basisCents, actualCentsByCategory, daysInMonth, elapsedDays);
  const totalActualCents = plan.rows.reduce((total, row) => total + row.actualCents, 0);
  const rows = plan.rows.map((row) => {
    const actual = fromCents(row.actualCents);
    const target = fromCents(row.targetCents);
    const projection = fromCents(row.projectedCents);
    const usage = row.targetCents > 0 ? row.actualCents / row.targetCents : 0;
    const over = row.actualCents > row.targetCents;
    const width = Math.max(0, Math.min(100, (over ? (row.targetCents > 0 ? 2 - usage : 0) : usage) * 100));
    const tone = over ? "overspent" : usage >= 0.75 ? "caution" : "calm";
    const overLabel = over ? `Over by ${cad(fromCents(row.actualCents - row.targetCents))}` : "";
    const targetPercent = state.budget.find((item) => item.category === row.category).target;
    const details = row.category === "Essentials"
      ? `${cad(actual)} in line items and transactions marked Essentials`
      : row.category === "Fun / Wants"
        ? `${cad(actual)} in line items and transactions marked Wants`
        : `${cad(actual)} recorded ${row.category.toLowerCase()} activity`;
    const calculation = `${details}; ${targetPercent}% × ${cad(fromCents(basisCents))} income received this month (including benefits) = ${cad(target)}`;
    return `<div class="budget-row"><span>${definitions[row.category] ? term(row.category, "", calculation) : esc(row.category)}</span><div><div class="allowance-track ${tone}" role="progressbar" aria-label="${esc(row.category)} budget usage" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${width}" aria-valuetext="${esc(`${cad(actual)} used of ${cad(target)}${overLabel ? `; ${overLabel}, bar drains from the right as overage grows` : ""}`)}"><span style="width:${width}%"></span></div><div class="muted budget-figures"><span>Month to date, ${monthLabel} 1–${elapsedDays}: ${cad(actual)}</span><span>Full month target: ${cad(target)}</span><span>Projected month end: ${cad(projection)}</span>${overLabel ? `<span class="overdue">${overLabel}</span>` : ""}</div></div><span class="progress-target">${esc(targetPercent)}%</span></div>`;
  });
  return `${rows.join("")}<div class="budget-row budget-summary"><strong>Plan Total</strong><div class="budget-figures"><span>Month to date, ${monthLabel} 1–${elapsedDays}: ${cad(fromCents(totalActualCents))}</span><span>Full month target: ${cad(fromCents(plan.targetTotalCents))}</span><span>Projected month end: ${cad(fromCents(plan.projectedTotalCents))}</span></div></div>`;
}
function budgetSplitLabel() {
  return state.budget.map((item)=>String(Number(item.target))).join(" / ");
}
function categorySpend(categories) {
  const byCategory = metrics().ledger.expensesByCategoryCents;
  return fromCents(categories.reduce((total, category) => total + (byCategory[category] || 0), 0));
}
function overviewScreen() {
  const m = metrics();
  const cashFlowNet = subtractMoney(m.income, m.expenses);
  const todayLabel = new Intl.DateTimeFormat("en-CA", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(Date.now() - 6 * 60 * 60 * 1000));
  const liabilities = m.accounts.filter((account) => account.kind === "liability");
  const currentLiabilities = amount(liabilities.filter((account) => /credit card/i.test(account.accountType || "")));
  const longTermLiabilities = subtractMoney(m.debt, currentLiabilities);
  const latestScore = latestCreditScore();
  return `${pageHeading(todayLabel, `Good evening, ${esc(displayName(signedInUser))}.`, "Here’s your household money at a glance.")}
    <div class="grid stats-grid">
      ${statCard("Net Worth", cad(m.netWorth), state.history.length ? "Assets less liabilities" : "No history recorded yet", "↗", `${cad(m.assets)} − ${cad(m.debt)} = ${cad(m.netWorth)}`)}
      ${statCard("Liquid Assets", cad(m.liquid), "Available across chequing & savings", "◉", `${cad(m.liquid)} in cash accounts`)}
      ${statCard("Cash Flow", cad(cashFlowNet), `${cad(m.income)} income · ${cad(m.expenses)} spending`, "↔", `${cad(m.income)} − ${cad(m.expenses)} = ${cad(cashFlowNet)}`)}
      ${statCard("Total Liabilities", cad(m.debt), liabilities.length ? "Recorded household debts" : "No debts recorded yet", "⌁", `${cad(currentLiabilities)} current + ${cad(longTermLiabilities)} long-term = ${cad(m.debt)}`)}
    </div>
    ${personalWantsMarkup(false)}
    <div class="grid content-grid"><section class="card chart-card"><div class="card-header"><div><h2>Net Worth History</h2><p>Household assets less liabilities · last 6 months</p></div><span class="pill green">Six-month view</span></div>${chartMarkup()}</section><section class="card breakdown-card"><div class="card-header"><div><h2>Assets Ownership</h2><p>One shared view, no double-counting</p></div><button class="button small" data-screen="balance">Details</button></div>${ownerBreakdown()}</section></div>
    <div class="grid content-grid"><section class="card"><div class="card-header"><div><h2>Monthly Plan</h2><p>Read-only summary · ${budgetSplitLabel()} split; based on income received this month (including benefits).</p></div><button class="button small" data-screen="budgeting">Open Budgeting</button></div>${budgetMarkup()}</section>${accountantMessagesMarkup()}</div>
    <div class="grid content-grid"><section class="card"><div class="card-header"><div><h2>What's Ahead</h2><p>Due dates, overdue payments, statements, and expected paydays. Planning only; nothing is paid automatically.</p></div><button class="button small" data-screen="budgeting">Open schedule</button></div>${upcomingObligationsMarkup(12)}</section><section class="card section-card credit-score-summary"><div class="section-title-row"><div><h2>Credit Score</h2><p class="muted" style="font-size:11px;margin:5px 0 0">${latestScore.unavailable ? "No score or credit cards recorded" : latestScore.estimated ? "Estimate — not your official score" : `Latest recorded score · ${dateLabel(latestScore.date)}`}</p></div><button class="button small" data-screen="debts" data-credit-score="true">Details</button></div><div class="credit-score-value">${latestScore.score}<span>${latestScore.direction}</span></div></section></div>
    `;
}
function balanceScreen() {
  const m = metrics();
  const accounts = visibleAccounts();
  const owners = ["Partner A", "Partner B", "Joint"];
  const currentLiabilities = amount(accounts.filter((a)=>a.kind==="liability"&&/credit card/i.test(a.accountType || "")));
  const longTermLiabilities = amount(accounts.filter((a)=>a.kind==="liability"&&!/credit card/i.test(a.accountType || "")));
  const rows = owners.map((owner) => {
    const owned = accounts.filter((a) => a.owner === owner);
    const assets = amount(owned.filter((a) => a.kind !== "liability"));
    const debt = amount(owned.filter((a) => a.kind === "liability"));
    return `<tr><td data-label="Owner"><strong>${esc(displayName(owner))}</strong></td><td data-label="Liquid assets" class="amount">${cad(amount(owned.filter((a) => a.kind === "cash")))}</td><td data-label="Investments" class="amount">${cad(amount(owned.filter((a) => a.kind === "investment")))}</td><td data-label="Total assets" class="amount">${cad(assets)}</td><td data-label="Liabilities" class="amount">${cad(debt)}</td><td data-label="Net worth" class="amount">${cad(subtractMoney(assets, debt))}</td></tr>`;
  }).join("");
  const assetParts = `${cad(amount(accounts.filter((a) => a.kind === "cash")))} liquid + ${cad(amount(accounts.filter((a) => a.kind === "investment")))} investments + ${cad(amount(accounts.filter((a) => a.kind !== "cash" && a.kind !== "investment" && a.kind !== "liability")))} other assets = ${cad(m.assets)}`;
  const liabilityParts = accounts.filter((account) => account.kind === "liability")
    .map((account) => `${esc(account.name)} ${cad(account.shownBalance)}`).join(" + ") || "No recorded debt";
  return `${pageHeading("The full picture", "Balance Sheet", "What you own, what you owe, and how your household is progressing.", `<button class="button primary" data-action="account-add">+ Add account</button><button class="button" disabled title="Account linking is not set up yet — accounts are added by hand.">Link account</button>`)}
    <div class="grid stats-grid">${statCard("Assets", cad(m.assets), "Cash + investment accounts", "◫", assetParts)}${statCard("Liquid Assets", cad(m.liquid), "Accessible cash balances", "◉", `${cad(amount(accounts.filter((a) => a.kind === "cash")))} across recorded cash accounts = ${cad(m.liquid)}`)}${statCard("Illiquid Assets", cad(Math.max(0, subtractMoney(m.assets, m.liquid))), "Investments & long-term holdings", "▤", `${cad(m.assets)} − ${cad(m.liquid)} = ${cad(Math.max(0, subtractMoney(m.assets, m.liquid)))}`)}${statCard("Net Worth", cad(m.netWorth), "Assets less all liabilities", "↗", `${cad(m.assets)} − ${cad(m.debt)} = ${cad(m.netWorth)}`)}</div>
    ${sectionCard("Ownership Breakdown", "Personal accounts and the shared household bucket. Joint balances are included once in Combined Household.", `<div class="table-wrap owner-table-wrap"><table class="owner-balance-table mobile-table"><thead><tr>${["Owner","Liquid assets","Investments","Total assets","Liabilities","Net worth"].map((label)=>`<th>${esc(label)}</th>`).join("")}</tr></thead><tbody>${rows}<tr class="household-total"><td data-label="Owner"><strong>Household total</strong></td><td data-label="Liquid assets" class="amount">${cad(amount(accounts.filter((a)=>a.kind==="cash")))}</td><td data-label="Investments" class="amount">${cad(amount(accounts.filter((a)=>a.kind==="investment")))}</td><td data-label="Total assets" class="amount">${cad(m.assets)}</td><td data-label="Liabilities" class="amount">${cad(m.debt)}</td><td data-label="Net worth" class="amount">${cad(m.netWorth)}</td></tr></tbody></table></div>`, `<label class="muted" style="font-size:10px">Shared money in one-person view <strong>${jointShare}%</strong></label><input id="jointShare" type="range" min="0" max="100" value="${jointShare}" style="width:95px;accent-color:#32865a">`)}
    <div class="grid content-grid"><section class="card"><div class="card-header"><div><h2>Money Health</h2><p>Indicators based on tracked data, with plain explanations.</p></div></div><div class="ratio-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">${ratioCard("Savings Rate", pct(m.savingsRate, 1), "Actual income less expenses", `${cad(subtractMoney(m.income,m.expenses))} ÷ ${cad(m.income)} = ${pct(m.savingsRate,1)}`)}${ratioCard("Debt-to-Income Ratio", pct(m.dti, 1), "Scheduled debt payments ÷ gross", `${cad(m.monthlyDebtPayments)} ÷ ${cad(m.grossMonthly)} = ${pct(m.dti,1)}`)}${ratioCard("Liquidity Ratio / Emergency Runway", `${m.liquidRatio.toFixed(1)} mo`, "Target: 3–6 months", `${cad(m.liquid)} ÷ ${cad(m.essentials)} essential expenses = ${m.liquidRatio.toFixed(1)} months`)}${ratioCard("Debt-to-Asset Ratio", pct(m.debtAsset, 1), "Liabilities ÷ assets", `${cad(m.debt)} ÷ ${cad(m.assets)} = ${pct(m.debtAsset,1)}`)}</div></section></div>
    ${sectionCard("Accounts", "Account management lives here. Cash accounts are classified liquid; investment holdings are classified illiquid in the account data. Closed accounts with balances remain included until their balances are updated.", accountTable(accounts))}`;
}
function accountTable(accounts) {
  const labels = ["Account", "Institution", "Owner", "Type", "Balance", "Details", "Actions"];
  if (!accounts.length) return `<div class="empty-state">No accounts have been added.</div>`;
  return `<div class="table-wrap"><table class="account-table mobile-table">${tableHeader(labels)}<tbody>${accounts.map((a) => {
    const monthlyInterest = fromCents(roundedDivision(toCents(a.shownBalance) * HouseholdMath.toBasisPoints(a.apr || "0.00"), 120000));
    const minimum = minimumPaymentInfo(a);
    const minimumAmount = fromCents(HouseholdMath.shareCents(minimum.amountCents,a.owner,view,jointShare));
    const minimumLabel = minimum.estimated ? `≈ ${cad(minimumAmount)} estimated minimum` : minimum.noMinimum ? "No minimum payment" : minimum.missing ? "minimum not entered" : `${cad(minimumAmount)} minimum payment`;
    const typeLabel = a.kind === "liability" ? a.accountType || "Debt" : `${a.accountType || a.bucket || "Cash"} · ${a.assetLiquidity || (a.kind === "cash" ? "liquid" : "illiquid")}`;
    const details = a.kind === "liability"
      ? `${String(a.apr || "0.00")}% APR · due ${a.dueDay ? `day ${a.dueDay}` : a.dueDate ? dateLabel(a.dueDate) : "not set"}${/credit card/i.test(a.accountType || "") ? ` · statement ${a.statementDate ? dateLabel(a.statementDate) : "not set"}` : ""}${a.paymentMethod?` · ${a.paymentMethod==="automatic"?"automatic":"by hand"}`:""}`
      : a.kind === "investment" ? `ACB ${cad(sharedAmount(a.acb || 0, a.owner))}` : `•••• ${esc(a.last4 || "—")}`;
    return `<tr><td data-label="Account"><div class="merchant-cell"><span class="merchant-icon">${a.kind === "liability" ? "↘" : a.kind === "investment" ? "◉" : "▣"}</span><strong>${esc(a.name)}</strong>${a.closed?`<span class="pill">Closed</span>`:""}</div></td><td data-label="Institution">${esc(a.institution)}</td><td data-label="Owner">${esc(displayName(a.owner))}</td><td data-label="Type"><span class="pill">${a.kind === "liability" ? term("Credit Card / Loan", "", `${cad(a.shownBalance)} × ${String(a.apr || "0.00")}% ÷ 12 ≈ ${cad(monthlyInterest)} estimated monthly interest; ${minimumLabel}`, { label: typeLabel }) : esc(typeLabel)}</span></td><td data-label="Balance" class="amount">${cad(a.shownBalance)}</td><td data-label="Details">${details}</td><td data-label="Actions"><div class="action-row"><button class="table-action" data-edit-account="${esc(a.id)}">Edit</button><button class="table-action" data-action="account-close" data-account-id="${esc(a.id)}">${a.closed?"Reopen":"Close"}</button><button class="table-action" data-action="account-remove" data-account-id="${esc(a.id)}">Remove</button></div></td></tr>`;
  }).join("")}</tbody></table></div>`;
}
function scheduleList(limit = 20, days = null) {
  const rows = forecastOccurrences(days ?? 90).slice(0, limit);
  return rows.map((item) => `<div class="forecast-item"><div class="forecast-date">${dateLabel(item.date)}</div><div><div class="forecast-name">${esc(item.name)}</div><div class="forecast-meta">${esc(item.cadence)} · ${esc(displayName(item.owner))}</div></div><div class="forecast-amount ${item.type === "income" ? "trend" : ""}">${item.type === "income" ? "+" : "−"}${cad(sharedAmount(item.amount, item.owner))}</div><div style="text-align:right"><span class="pill ${item.status === "Actual / Cleared" ? "green" : "amber"}">${esc(item.status)}</span><div><button class="table-action" data-edit-schedule="${esc(item.id)}">Edit</button>${item.type==="bill"?`<button class="table-action" data-action="schedule-end" data-schedule-id="${esc(item.id)}">End bill</button>`:`<button class="table-action" data-action="schedule-delete" data-schedule-id="${esc(item.id)}">Remove</button>`}</div></div></div>`).join("") || `<div class="empty-state">No scheduled items for this view.</div>`;
}
function recurringBillsMarkup() {
  const bills=(state.schedule||[]).filter((item)=>item.type==="bill"&&relevantOwner(item.owner)>0);
  if(!bills.length)return `<div class="empty-state">No repeating bills have been added.</div>`;
  return `<div class="metric-list obligation-list repeating-bills">${bills.map((bill)=>{
    const account=state.accounts.find((item)=>item.id===bill.paidFromAccountId);
    const label=bill.active===false?"Ended":`${bill.fixedVariable||"Not marked"} · ${bill.paymentMethod==="automatic"?"Automatic withdrawal":bill.paymentMethod==="manual"?"Paid by hand":"Payment method not set"}`;
    return `<div class="metric-row ${bill.active===false?"muted":""}"><span><strong>${esc(bill.name)}</strong><small>${dateLabel(bill.date)} · day ${bill.dueDay||new Date(`${bill.date}T12:00:00Z`).getUTCDate()} · ${esc(displayName(bill.owner))} · ${esc(account?.name||"Paying account not set")}</small></span><span>${cad(sharedAmount(bill.amount,bill.owner))}</span><span class="pill ${bill.active===false?"":"amber"}">${esc(label)}</span><span><button class="table-action" data-edit-schedule="${esc(bill.id)}">Edit</button>${bill.active===false?"":`<button class="table-action" data-action="schedule-end" data-schedule-id="${esc(bill.id)}">End bill</button>`}</span></div>`;
  }).join("")}</div>`;
}
function monthlyDateForDay(year,month,day) {
  const lastDay=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  return `${String(year).padStart(4,"0")}-${String(month+1).padStart(2,"0")}-${String(Math.min(day,lastDay)).padStart(2,"0")}`;
}
function debtPaymentRecorded(debt,date) {
  const month=date.slice(0,7);
  const paidCents=(state.transactions||[]).filter((transaction)=>transaction.type==="transfer"&&transaction.category==="Debt repayment"&&
    transaction.status==="Actual"&&transaction.debtAccountId===debt.id&&transaction.date.startsWith(month))
    .reduce((sum,transaction)=>sum+amountCents(transaction,"amount"),0);
  const minimum=minimumPaymentInfo(debt).amountCents;
  return paidCents>0&&(minimum===0||paidCents>=minimum);
}
function upcomingObligations() {
  const today=householdDate();
  const todayDate=new Date(`${today}T12:00:00Z`);
  const due=[];
  for(const item of state.schedule||[]){
    if(item.type!=="bill"||item.active===false||relevantOwner(item.owner)<=0)continue;
    let date=item.date;
    if(item.status==="Actual / Cleared"){
      date=nextOccurrence(date,item.cadence);
      while(date<today)date=nextOccurrence(date,item.cadence);
    }
    if(date<=today||dayDiff(date)<=30)due.push({date,name:item.name,amount:item.amount,owner:item.owner,accountId:item.paidFromAccountId,kind:"bill",method:item.paymentMethod});
  }
  for(const debt of state.accounts||[]){
    if(debt.kind!=="liability"||debt.closed||Number(debt.balance)<=0||relevantOwner(debt.owner)<=0)continue;
    const dueDay=Number(debt.dueDay)||Number(debt.dueDate?.slice(8,10));
    if(!Number.isInteger(dueDay)||dueDay<1||dueDay>31)continue;
    let year=todayDate.getUTCFullYear(),month=todayDate.getUTCMonth();
    let date=monthlyDateForDay(year,month,dueDay);
    if(debtPaymentRecorded(debt,date)){
      month+=1;
      if(month>11){month=0;year+=1;}
      date=monthlyDateForDay(year,month,dueDay);
    }
    const minimum=minimumPaymentInfo(debt);
    if(date<=today||dayDiff(date)<=30)due.push({date,name:debt.name,amount:minimum.missing?null:fromCents(minimum.amountCents),estimated:minimum.estimated,noMinimum:minimum.noMinimum,owner:debt.owner,accountId:debt.paidFromAccountId,kind:"debt",method:debt.paymentMethod,paid:debtPaymentRecorded(debt,date)});
  }
  for(const account of state.accounts||[]){
    if(account.kind!=="liability"||account.closed||!relevantOwner(account.owner)||!account.statementDate)continue;
    const day=Number(account.statementDate.slice(8,10));
    if(!Number.isInteger(day))continue;
    let year=todayDate.getUTCFullYear(),month=todayDate.getUTCMonth();
    let date=monthlyDateForDay(year,month,day);
    if(date<today){month+=1;if(month>11){month=0;year+=1;}date=monthlyDateForDay(year,month,day);}
    if(dayDiff(date)<=30)due.push({date,name:`${account.name} statement`,amount:0,owner:account.owner,kind:"statement"});
  }
  const paydays=forecastOccurrences(30).filter((item)=>item.type==="income").map((item)=>({...item,kind:"income",name:`${item.name} (payday)`}));
  return [...due,...paydays].sort((a,b)=>a.date.localeCompare(b.date));
}
function upcomingObligationsMarkup(limit=20) {
  const rows=upcomingObligations().slice(0,limit);
  if(!rows.length)return `<div class="empty-state">No payments or paydays are due in the next 30 days.</div>`;
  return `<div class="metric-list obligation-list">${rows.map((item)=>{
    const days=dayDiff(item.date);
    const status=item.kind==="statement"?"Statement date":item.kind==="income"?"Expected":item.paid?"Paid this month":days<0?"Overdue":days<=5?"Due soon":"Upcoming";
    const account=state.accounts.find((entry)=>entry.id===item.accountId);
    const amountText=item.kind==="statement"?"Statement":item.kind==="income"?`+${cad(sharedAmount(item.amount,item.owner))}`:item.amount===null?"Amount not set":`${item.estimated?"≈ ":""}${cad(sharedAmount(item.amount,item.owner))}${item.estimated?" estimated":""}`;
    const style=days<0&&!item.paid?"overdue":days<=5&&days>=0?"due-soon":"";
    return `<div class="metric-row ${style}"><span><strong>${esc(item.name)}</strong><small>${dateLabel(item.date)} · ${esc(account?.name||"Paying account not set")} · ${esc(displayName(item.owner))}${item.method?` · ${item.method==="automatic"?"Automatic":"By hand"}`:""}</small></span><strong>${amountText}</strong><span class="pill ${days<0&&!item.paid?"red":days<=5&&days>=0?"amber":item.paid?"green":""}">${esc(status)}</span></div>`;
  }).join("")}</div>`;
}
function inferredPaydays(income, today) {
  const groups=new Map();
  for(const item of income){
    if(!item.isPay&&!item.payAllocationCents)continue;
    const key=`${item.owner}|${String(item.merchant||"").trim().toLowerCase()}`;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(item.date);
  }
  const estimates=[];
  for(const dates of groups.values()){
    const unique=[...new Set(dates)].sort();
    if(unique.length<2)continue;
    const recent=unique.slice(-5);
    const gaps=recent.slice(1).map((date,index)=>Math.round((new Date(`${date}T12:00:00Z`)-new Date(`${recent[index]}T12:00:00Z`))/86400000));
    const gap=gaps.slice().sort((a,b)=>a-b)[Math.floor(gaps.length/2)];
    let cadence;
    if(gap>=6&&gap<=8)cadence="weekly";
    else if(gap>=12&&gap<=16){
      const monthDays=recent.map((date)=>Number(date.slice(8,10)));
      const halfMonth=recent.length>=3&&monthDays.every((day)=>day<=3||(day>=13&&day<=17)||day>=28);
      cadence=halfMonth?"semi-monthly":"biweekly";
    }else if(gap>=27&&gap<=32)cadence="monthly";
    else continue;
    const last=recent[recent.length-1];
    if(dayDiff(last)<-90)continue;
    let next=last;
    for(let count=0;next<=today&&count<100;count+=1){
      if(cadence==="monthly")next=nextOccurrence(next,"Monthly");
      else if(cadence==="semi-monthly"){
        const date=new Date(`${next}T12:00:00Z`);
        const day=date.getUTCDate();
        if(day<=3)date.setUTCDate(15);
        else if(day<=17)date.setUTCDate(new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate());
        else {date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+1);date.setUTCDate(15);}
        next=date.toISOString().slice(0,10);
      }else{
        const date=new Date(`${next}T12:00:00Z`);
        date.setUTCDate(date.getUTCDate()+(cadence==="weekly"?7:14));
        next=date.toISOString().slice(0,10);
      }
    }
    if(next>today)estimates.push({date:next,lastDate:last,cadence});
  }
  return estimates.sort((a,b)=>a.date.localeCompare(b.date));
}
function budgetPaceModel() {
  const today=householdDate();
  const income=visibleTransactions().filter((item)=>item.type==="income"&&item.status==="Actual"&&item.date<=today&&HouseholdMath.countsTowardSpending(item))
    .sort((a,b)=>b.date.localeCompare(a.date));
  const lastPay=income.find((item)=>item.isPay||item.payAllocationCents)||income[0];
  if(!lastPay)return null;
  const manual=forecastOccurrences(90).find((item)=>item.type==="income"&&item.status==="Expected"&&item.date>=today);
  const inferred=manual?[]:inferredPaydays(income,today);
  const payday=manual||inferred[0];
  const start=manual?lastPay.date:inferred.length?inferred.map((item)=>item.lastDate).sort()[0]:lastPay.date;
  const periodDays=payday?Math.max(1,dayDiff(payday.date)-dayDiff(start)):null;
  const elapsedDays=periodDays?Math.max(1,Math.min(periodDays,dayDiff(today)-dayDiff(start)+1)):0;
  const periodIncome=income.filter((item)=>item.date>=start);
  const targets=Object.fromEntries(PAY_ALLOCATION_FIELDS.map(([label,category,field])=>{
    const cents=periodIncome.reduce((sum,item)=>{
      const allocation=allocatePayCents(amountCents(item,"amount"));
      return sum+HouseholdMath.shareCents(Number(allocation[label]||0),item.owner,view,jointShare);
    },0);
    return [label,cents];
  }));
  const transactions=visibleTransactions().filter((item)=>item.status==="Actual"&&item.date>=start&&item.date<=today&&HouseholdMath.countsTowardSpending(item));
  const spent={
    Needs:transactions.filter((item)=>item.type==="expense").reduce((sum,item)=>sum+HouseholdMath.transactionClassificationCents(item,"Essentials",view,jointShare),0),
    Wants:transactions.filter((item)=>item.type==="expense").reduce((sum,item)=>sum+HouseholdMath.transactionClassificationCents(item,"Wants",view,jointShare),0),
    "Debt Repayment":transactions.filter((item)=>item.category==="Debt repayment").reduce((sum,item)=>sum+HouseholdMath.shareCents(amountCents(item,"amount"),item.owner,view,jointShare),0),
    Savings:transactions.filter((item)=>item.category==="General savings").reduce((sum,item)=>sum+HouseholdMath.shareCents(amountCents(item,"amount"),item.owner,view,jointShare),0),
    Investments:transactions.filter((item)=>item.category==="Investment contribution").reduce((sum,item)=>sum+HouseholdMath.shareCents(amountCents(item,"amount"),item.owner,view,jointShare),0)
  };
  const daysToPay=payday?dayDiff(payday.date):null;
  const paydayNote=manual?`Next payday is scheduled for ${dateLabel(payday.date)}.`:payday?`Next payday is estimated for ${dateLabel(payday.date)} from recorded pay patterns.`:"Next payday is not available yet; record at least two paydays from the same source or add a scheduled payday.";
  return { targets, spent, periodDays, elapsedDays, daysToPay, paydayNote, manual, start };
}
function personalWantsMarkup(showPeriod) {
  const previousView = view;
  let start;
  try {
    view = "Combined Household";
    start = budgetPaceModel()?.start;
  } finally { view = previousView; }
  const balances = HouseholdMath.personalWantsAllowances(state, start, householdDate(), showPeriod);
  const rows = ["Partner A", "Partner B"].map((owner) => {
    const item = balances[owner];
    const overspent = item.balance < 0;
    const usage = item.topups > 0 ? item.spending / item.topups : 0;
    const fill = overspent ? (item.topups > 0 ? 2 - usage : 0) : usage;
    const width = Math.max(0, Math.min(100, fill * 100));
    const tone = overspent ? "overspent" : usage >= 0.75 ? "caution" : "calm";
    const balance = overspent ? `overspent by ${cad(fromCents(-item.balance))}` : `${cad(fromCents(item.balance))} left`;
    const label = `${displayName(owner)} wants — ${balance} (${cad(fromCents(item.spending))} spent of ${cad(fromCents(item.topups))} topped up)`;
    const recent = showPeriod ? (item.recentSpending.length
      ? `<ul class="allowance-spending-list">${item.recentSpending.map((entry) => `<li><span><strong>${esc(entry.name)}</strong><small>${dateLabel(entry.date)} · ${esc(entry.merchant)}${entry.shared ? " · Shared" : ""}</small></span><strong>${cad(fromCents(entry.amount))}</strong></li>`).join("")}</ul>`
      : `<small>No wants spending yet.</small>`) : "";
    return `<div class="allowance-row"><strong>${esc(label)}</strong><div class="allowance-track ${tone}" role="progressbar" aria-label="${esc(displayName(owner))} wants allowance" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${width}" aria-valuetext="${esc(label)}${overspent ? "; bar drains from the right as overspending grows" : ""}"><span style="width:${width}%"></span></div>${showPeriod ? `<small>${start ? `Since ${dateLabel(start)}: ${cad(fromCents(item.periodTopups))} topped up · ${cad(fromCents(item.periodSpending))} spent on purchases, net of recorded returns` : "Record a payday to see this period's top-ups and spending."}</small>` : ""}${recent}</div>`;
  }).join("");
  const working = ["Partner A", "Partner B"].map((owner) => {
    const item = balances[owner];
    return `<div>${esc(displayName(owner))}: ${cad(fromCents(item.topups))} top-ups − ${cad(fromCents(item.spending))} wants spending = ${cad(fromCents(item.balance))}</div>`;
  }).join("");
  return sectionCard("Personal wants allowances", "Virtual bookkeeping, shared equally at each pay. No bank money moves; balances carry over. An overspent bar drains from the right as the overage grows.", `<div class="allowance-list">${rows}</div>${showPeriod ? "" : `<details><summary>Show the working</summary><div class="notice">${working}<small>Based on recorded pay allocations and want-marked expenses through today. Joint amounts split equally; an odd cent goes to ${esc(displayName("Partner A"))}. Expenses with recorded returns are shown net of those returns. Income without a recorded wants allocation adds nothing.</small></div></details>`}`);
}
function budgetPaceMarkup() {
  const pace = budgetPaceModel();
  if (!pace) return `<div class="empty-state">Record a payday to start tracking this pay period.</div>`;
  const { targets, spent, periodDays, elapsedDays, daysToPay, paydayNote, manual } = pace;
  return `<div class="notice">${paydayNote} Pace targets use the current configured budget shares.</div><div class="metric-list">${PAY_ALLOCATION_FIELDS.map(([label,category])=>{
    const target=targets[label]||0;
    const targetPercent=state.budget.find((item)=>item.category===category)?.target;
    const used=spent[label]||0;
    const left=target-used;
    const paceLimit=periodDays?Math.round(target*elapsedDays/periodDays):0;
    const ahead=periodDays&&used>paceLimit&&target>0;
    return `<div class="metric-row ${ahead?"pace-warning":""}"><span><strong>${esc(label)} · ${esc(Number(targetPercent))}%</strong><small>${ahead?"Running ahead of the pay-period pace":"Current period allocation"}</small></span><strong>${left<0?`Over by ${cad(fromCents(-left))}`:`${cad(fromCents(left))} left`}</strong><span>${daysToPay===null?"Payday not yet estimated":`${daysToPay} day${daysToPay===1?"":"s"} to ${manual?"":"estimated "}payday`}</span></div>`;
  }).join("")}</div>`;
}
function accountantSummary() {
  const previousView = view;
  view = "Combined Household";
  try {
    const today = householdDate();
    const month = today.slice(0, 7);
    const current = visibleTransactions().filter((item) => item.status === "Actual" && item.date.startsWith(month) &&
      item.date <= today && HouseholdMath.countsTowardSpending(item));
    const income = current.filter((item) => item.type === "income").reduce((sum, item) => sum + amountCents(item, "amount"), 0);
    const expenses = current.filter((item) => item.type === "expense").reduce((sum, item) =>
      sum + HouseholdMath.transactionNetExpenseCents(item, "Combined Household", jointShare), 0);
    const accounts = visibleAccounts((item) => item.kind !== "liability");
    const debts = visibleAccounts((item) => item.kind === "liability");
    const m = metrics();
    const pace = budgetPaceModel();
    const target = state.debtPlanMonthlyTarget === undefined ? suggestedDebtMonthlyTarget() : Math.max(0, Number(state.debtPlanMonthlyTarget) || 0);
    const projection = simulateSnowball(debts, target);
    const upcoming = upcomingObligations().filter((item) => item.kind !== "statement" && dayDiff(item.date) >= 0 && dayDiff(item.date) <= 14);
    const hasManualPayday = forecastOccurrences(90).some((item) => item.type === "income" && item.status === "Expected" && item.date >= today);
    const inferred = hasManualPayday ? [] : inferredPaydays(
      visibleTransactions().filter((item) => item.type === "income" && item.status === "Actual" && item.date <= today), today
    ).filter((item) => dayDiff(item.date) <= 14);
    const lines = [
      `Ferrer Accounting & Finance — household summary`,
      `Date: ${today}`,
      "",
      "Money in accounts:",
      ...(accounts.length ? accounts.map((item) => `- ${item.name} (${displayName(item.owner)}): ${cad(item.shownBalance)}${item.closed ? " (closed)" : ""}`) : ["- None recorded"]),
      "Debts:",
      ...(debts.length ? debts.map((item) => `- ${item.name} (${displayName(item.owner)}): ${cad(item.shownBalance)}${item.closed ? " (closed)" : ""}`) : ["- None recorded"]),
      `Total owed: ${cad(m.debt)}`,
      `Net worth: ${cad(m.netWorth)}`,
      `Income this month: ${cad(fromCents(income))}`,
      `Expenses this month: ${cad(fromCents(expenses))}`,
      "Pay-period budget pace:",
      ...(pace ? PAY_ALLOCATION_FIELDS.map(([label]) => {
        const remaining = (pace.targets[label] || 0) - (pace.spent[label] || 0);
        return `- ${label}: ${remaining < 0 ? `over by ${cad(fromCents(-remaining))}` : `${cad(fromCents(remaining))} left`}; ${pace.daysToPay === null ? "next payday not available" : `${pace.daysToPay} days to ${pace.manual ? "" : "estimated "}payday`}`;
      }) : ["- Not available: record a payday."]),
      "Upcoming bills and paydays (next 14 days):",
      ...(upcoming.length || inferred.length ? [
        ...upcoming.map((item) => `- ${item.date}: ${item.name} · ${item.amount === null ? "amount not set" : cad(item.amount)}${item.estimated ? " (estimated)" : ""} · ${state.accounts.find((account) => account.id === item.accountId)?.name || "account not set"}`),
        ...inferred.map((item) => `- ${item.date}: estimated payday`)
      ] : ["- None recorded"]),
      `Debt-free projection: ${projection.months === 0 ? "Debt-free today" : projection.months ? projectedMonth(projection.months) : "Not available"}`,
      `Unmatched receipts: ${(state.groceryReceipts || []).filter((item) => item.matched !== true).length}`
    ];
    return lines.join("\n");
  } finally { view = previousView; }
}
function emergencyFundSuggested() {
  const today=householdDate();
  const expenses=visibleTransactions().filter((item)=>item.type==="expense"&&item.status==="Actual"&&item.date<=today&&HouseholdMath.countsTowardSpending(item));
  if(!expenses.length)return {target:null,monthly:null,days:0};
  const first=expenses.map((item)=>item.date).sort()[0];
  const days=Math.max(1,1-dayDiff(first));
  const total=expenses.reduce((sum,item)=>sum+HouseholdMath.transactionNetExpenseCents(item,view,jointShare),0);
  const monthly=Math.round(total*365.2425/12/days);
  return {monthly:fromCents(monthly),target:fromCents(Math.round(total*365.2425/2/days)),days};
}
function goalProgress(goal) {
  const accounts=visibleAccounts((account)=>goal.linkedAccountIds?.includes(account.id));
  const linked=accounts.reduce((sum,account)=>sum+toCents(account.shownBalance),0);
  const share=goal.share==="Investments"?"Investments":"Savings";
  const assigned=visibleTransactions().filter((item)=>item.type==="income"&&item.status==="Actual").reduce((sum,item)=>{
    const allocation=item.payAllocationCents||allocatePayCents(amountCents(item,"amount"));
    return sum+HouseholdMath.shareCents(Number(allocation[share]||0),item.owner,view,jointShare);
  },0);
  return {linked,assigned,total:Math.min(toCents(goal.targetAmount),linked+assigned)};
}
function goalsMarkup() {
  const goals=(state.goals||[]).filter((goal)=>relevantOwner(goal.owner)>0);
  const active=goals.filter((goal)=>goal.status!=="ended");
  if(!active.length)return `<div class="empty-state">Add a savings goal to track progress without moving money.</div>`;
  return `<div class="goal-list">${active.map((goal)=>{
    const progress=goalProgress(goal);
    const target=toCents(goal.targetAmount);
    const percent=target?Math.min(100,progress.total/target*100):0;
    return `<article class="goal-card"><div class="goal-head"><strong>${esc(goal.name)}</strong><span class="pill">${goal.targetDate?`Target ${dateLabel(goal.targetDate)}`:"No target date"}</span></div><div class="progress"><span style="width:${percent}%"></span></div><div class="goal-progress"><span>${cad(fromCents(progress.total))} of ${cad(fromCents(target))} · ${percent.toFixed(0)}%</span><small>${cad(fromCents(progress.linked))} linked balance + ${cad(fromCents(progress.assigned))} assigned through ${esc(goal.share)} share</small></div><div class="goal-actions"><button class="table-action" data-action="goal-edit" data-goal-id="${esc(goal.id)}">Edit</button><button class="table-action" data-action="goal-end" data-goal-id="${esc(goal.id)}">End goal</button></div></article>`;
  }).join("")}</div>`;
}
function cashflowScreen() {
  const m = metrics();
  const forecast = forecastOccurrences(forecastDays);
  const monthKey=householdDate().slice(0,7);
  const expectedThisMonth=sumMoney(forecastOccurrences(31).filter((item)=>item.type==="income"&&item.date.startsWith(monthKey)).map((item)=>sharedAmount(item.amount,item.owner)));
  const reconciliationExample = forecast.find((item) => item.status !== "Actual / Cleared");
  const reconciliationCalculation = reconciliationExample
    ? `${esc(reconciliationExample.name)} expects ${cad(sharedAmount(reconciliationExample.amount, reconciliationExample.owner))} on ${dateLabel(reconciliationExample.date)}; a match must be within ±3 days and ±15% of that amount.`
    : "No expected paycheck or bill is available to match in this view.";
  const bills = sumMoney(forecast.filter((s) => s.type === "bill").map((s) => sharedAmount(s.amount, s.owner)));
  const expectedIncome = sumMoney(forecast.filter((s)=>s.type==="income").map((s)=>sharedAmount(s.amount, s.owner)));
  const cashFlowNet = subtractMoney(m.income, m.expenses);
  const fixedExpenses = categorySpend(["Housing & Utilities", "Housing", "Childcare", "Family & Childcare", "Subscriptions"]);
  const variableExpenses = subtractMoney(m.expenses, fixedExpenses);
  const payTransactions=visibleTransactions().filter((transaction)=>transaction.type==="income"&&transaction.isPay);
  return `${pageHeading("Give every dollar a job", "Budgeting", "Assign received pay to your household plan; expected pay and bills stay out of today's balances.", `<button class="button" data-action="transaction-add">+ Add income</button><button class="button primary" data-modal="schedule">+ Add recurring item</button>`)}
    ${sectionCard("Money In", "Expected income is from the recurring schedule; received income is the actual ledger total.", `<div class="metric-list"><div class="metric-row"><span>Expected this month</span><strong>${cad(expectedThisMonth)}</strong></div><div class="metric-row"><span>Income received</span><strong>${cad(m.income)}</strong></div><div class="metric-row"><span>Expected pay dates remain planning-only</span><strong class="pill amber">Expected</strong></div>${payTransactions.map((transaction)=>`<div class="metric-row"><span>${esc(transaction.merchant)} · ${dateLabel(transaction.date)}<small>Assigned using the selected income split</small></span><strong>${Object.entries(transaction.payAllocationCents||{}).map(([share,cents])=>`${esc(share)} ${cad(fromCents(HouseholdMath.shareCents(cents,transaction.owner,view,jointShare)))}`).join(" · ")}</strong></div>`).join("")}</div>`)}
    <div class="grid stats-grid">${statCard("Safe-to-Spend", cad(m.safe), `${cad(m.liquidChecking)} chequing − ${cad(m.dueBeforePay)} near-term bills`, "◈", `${cad(m.liquidChecking)} − ${cad(m.dueBeforePay)} = ${cad(m.safe)}`)}${statCard(`Expected income · ${forecastDays} days`, cad(expectedIncome), "Not counted in current net worth", "↗", "Expected deposits are not yet cash")} ${statCard(`Bills due · ${forecastDays} days`, cad(bills), "Upcoming bills & statements", "↘", `${cad(bills)} expected payments`)}${statCard("Actual cash flow", cad(cashFlowNet), `${cad(m.income)} income − ${cad(m.expenses)} expenses`, "↔", `${cad(m.income)} − ${cad(m.expenses)} = ${cad(cashFlowNet)}`)}</div>
    <div class="grid content-grid"><section class="card section-card"><div class="card-header"><div><h2>Expected vs. actual timeline</h2><p>Actuals reconcile within ±3 days and ±15% of an expected amount</p></div><div class="heading-actions">${[30,60,90].map((days)=>`<button class="button small ${forecastDays===days?"primary":""}" data-forecast-days="${days}">${days} days</button>`).join("")}</div></div>${scheduleList(forecast.length, forecastDays)}</section><section class="card"><div class="card-header"><div><h2>Safe-to-spend</h2><p>Before your next payday</p></div></div><div class="asset-total">${cad(m.safe)}<small>Current chequing balance less bills due before payday</small></div><div class="metric-list"><div class="metric-row"><span>Liquid chequing balances</span><strong>${cad(m.liquidChecking)}</strong></div><div class="metric-row"><span>Upcoming scheduled bills</span><strong>− ${cad(m.dueBeforePay)}</strong></div><div class="metric-row"><span>${term("Safe-to-Spend", "", `${cad(m.liquidChecking)} − ${cad(m.dueBeforePay)} = ${cad(m.safe)}`)}</span><strong>${cad(m.safe)}</strong></div></div><div style="padding:0 20px 18px"><div class="notice">${term("Reconciliation", "", reconciliationCalculation)} Paydays and bills remain Expected until a matching bank transaction clears.</div></div></section></div>
    <div class="grid content-grid"><section class="card"><div class="card-header"><div><h2>Monthly budget targets</h2><p>${budgetSplitLabel()} split · based on income received this month (including benefits)</p></div><button class="button small" data-action="budget">Customize targets</button></div>${budgetMarkup()}</section><section class="card"><div class="card-header"><div><h2>Fixed vs. variable</h2><p>All actual spending is included in one of these two groups.</p></div></div><div class="metric-list"><div class="metric-row"><span>${term("Gross vs. Net Income", "", `${cad(m.grossMonthly)} gross − ${cad(subtractMoney(m.grossMonthly,m.netMonthly))} estimated deductions = ${cad(m.netMonthly)} planned net deposits`)}</span><strong>${cad(m.income)} cleared net</strong></div><div class="metric-row"><span>${term("Fixed vs. Variable Expenses", "", `${cad(fixedExpenses)} fixed-style + ${cad(variableExpenses)} variable-style = ${cad(m.expenses)}`)}</span><strong>${cad(m.expenses)}</strong></div><div class="metric-row"><span>Fixed-style categories</span><strong>${cad(fixedExpenses)}</strong></div><div class="metric-row"><span>Variable-style categories</span><strong>${cad(variableExpenses)}</strong></div><div class="metric-row"><span>${term("Savings Rate", "", `${cad(subtractMoney(m.income,m.expenses))} ÷ ${cad(m.income)} = ${pct(m.savingsRate,1)}`)}</span><strong>${pct(m.savingsRate,1)}</strong></div></div></section></div>`;
}
function ledgerScreen() {
  let transactions = visibleTransactions().filter((t) =>
    (!search || `${t.merchant} ${t.category} ${categoryLabel(t.category)} ${(t.splits||[]).map((split)=>categoryLabel(split.category)).join(" ")} ${t.account} ${t.owner}`.toLowerCase().includes(search.toLowerCase())) &&
    (categoryFilter === "All categories" || t.type === "expense" && (categoryLabel(t.category) === categoryFilter || (t.splits||[]).some((split)=>categoryLabel(split.category)===categoryFilter)) ||
      t.type === "transfer" && ["Debt repayment", "General savings", "Investment contribution"].includes(t.category) && categoryGroup(t.category,t.merchant) === categoryFilter) &&
    (ledgerFilters.kind==="All kinds" || ledgerFilters.kind==="Income"&&t.type==="income" || ledgerFilters.kind==="Expenses"&&t.type==="expense" || ledgerFilters.kind==="Transfers"&&t.type==="transfer" || ledgerFilters.kind==="Scheduled"&&t.status==="Expected") &&
    (ledgerFilters.merchant==="All merchants"||t.merchant===ledgerFilters.merchant) &&
    (ledgerFilters.owner==="All owners"||t.owner===ledgerFilters.owner) &&
    (ledgerFilters.account==="All accounts"||t.account===ledgerFilters.account));
  if (ledgerSort.key === "amount") {
    transactions = HouseholdMath.sortTransactionsBySignedAmount(transactions, ledgerSort.direction, view, jointShare);
  } else {
    transactions.sort((a, b) => {
      const compared = String(a[ledgerSort.key] ?? "").localeCompare(String(b[ledgerSort.key] ?? ""), undefined, { numeric: true, sensitivity: "base" });
      return (compared || a.id.localeCompare(b.id)) * (ledgerSort.direction === "asc" ? 1 : -1);
    });
  }
  const categories = ["All categories", ...classifyCategories];
  const merchants=["All merchants",...new Set(state.transactions.map((transaction)=>transaction.merchant))];
  const owners=["All owners","Partner A","Partner B","Joint"];
  const accounts=["All accounts",...new Set(state.transactions.map((transaction)=>transaction.account).filter(Boolean))];
  const shownPurchases = fromCents(transactions.filter((transaction) => transaction.type === "expense")
    .reduce((sum, transaction) => sum + toCents(transaction.shownAmount), 0));
  return `${pageHeading("Every dollar, in the right place", "Smart Ledger", "Card purchases count as expenses; repayments and transfers stay neutral.", `<button class="button" data-action="transaction-add">+ Add income / debt payment</button><button class="button" data-action="card-credit-add">+ Record card credit</button><button class="button" data-action="receipt-manual">+ Add itemized expense</button>`)}
    <div class="grid stats-grid">${statCard("Actual income", cad(metrics().income), "Cleared deposits only", "↗", `${cad(metrics().income)} actual income`)}${statCard("Purchases & bills", cad(shownPurchases), "Sum of expense rows shown, before returns", "↘", `${cad(shownPurchases)} in displayed expense rows`)}${statCard("Monthly Debt Paid", cad(metrics().debtPaid), "Not double-counted as an expense", "⌁", `${cad(metrics().debtPaid)} cleared repayments`)}${statCard("Investment contributions", cad(metrics().invested), "Tracked separately from spending", "◉", `${cad(metrics().invested)} contributions`)}</div>
    <section class="card section-card"><div class="section-title-row"><div><h2>Transactions</h2><p class="muted" style="font-size:11px;margin:5px 0 0">${transactions.length} records · use Split to allocate a multi-category purchase</p></div><button class="button small" data-action="merchant-rules">Merchant rules (${state.merchantRules.length})</button></div><div class="filter-row"><input class="input search-input" id="ledgerSearch" value="${esc(search)}" placeholder="Search merchant, category, account…"><select class="select" id="kindFilter">${["All kinds","Income","Expenses","Transfers","Scheduled"].map((kind)=>`<option ${ledgerFilters.kind===kind?"selected":""}>${kind}</option>`).join("")}</select><select class="select" id="merchantFilter">${merchants.map((merchant)=>`<option ${ledgerFilters.merchant===merchant?"selected":""}>${esc(merchant)}</option>`).join("")}</select><select class="select" id="categoryFilter">${categories.map((category) => `<option ${category === categoryFilter ? "selected" : ""}>${esc(category)}</option>`).join("")}</select><select class="select" id="ownerFilter">${owners.map((owner)=>`<option ${ledgerFilters.owner===owner?"selected":""}>${owner}</option>`).join("")}</select><select class="select" id="accountFilter">${accounts.map((account)=>`<option ${ledgerFilters.account===account?"selected":""}>${esc(account)}</option>`).join("")}</select></div><div class="table-wrap ledger-table-wrap"><table class="ledger-table mobile-table">${ledgerTableHeader(["Date", "Merchant", "Category", "Owner", "Account", "Amount", "Actions"])}<tbody>${transactions.length ? transactions.map(transactionRow).join("") : `<tr><td colspan="7" class="empty-state">No transactions match these filters.</td></tr>`}</tbody></table></div></section>
    <div class="grid content-grid"><section class="card"><div class="card-header"><div><h2>Account routing rules</h2><p>Automatically keep movement separate from spending</p></div></div><div class="metric-list"><div class="metric-row"><span>Chequing → card / loan</span><strong><span class="pill green">Debt repayment · neutral</span></strong></div><div class="metric-row"><span>Chequing → TFSA / RRSP / FHSA</span><strong><span class="pill green">Investment contribution</span></strong></div><div class="metric-row"><span>Account → account / e-Transfer</span><strong><span class="pill">Internal transfer · neutral</span></strong></div><div class="metric-row"><span>Credit card swipe</span><strong><span class="pill amber">Expense + liability</span></strong></div></div></section></div>`;
}
function suggestedDebtMonthlyTarget() {
  const cutoff=new Date(`${householdDate()}T12:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate()-90);
  const date=cutoff.toISOString().slice(0,10);
  const income=visibleTransactions().filter((item)=>item.type==="income"&&item.status==="Actual"&&item.date>=date);
  const assigned=income.reduce((sum,item)=>{
    const allocation=item.payAllocationCents||allocatePayCents(amountCents(item,"amount"));
    return sum+HouseholdMath.shareCents(Number(allocation["Debt Repayment"]||0)+Number(allocation.Investments||0),item.owner,view,jointShare);
  },0);
  return fromCents(Math.round(assigned/3));
}
function simulateSnowball(debts, monthlyTarget) {
  const balances=new Map(debts.map((debt)=>[debt.id,toCents(debt.shownBalance)]));
  const paidOffMonths={};
  debts.filter((debt)=>toCents(debt.shownBalance)<=0).forEach((debt)=>{paidOffMonths[debt.id]=0;});
  const minimums=new Map(debts.map((debt)=>[debt.id,Math.max(0,HouseholdMath.shareCents(minimumPaymentInfo(debt).amountCents,debt.owner,view,jointShare))]));
  const minimumTotal=[...minimums.values()].reduce((sum,value)=>sum+value,0);
  const budget=Math.max(toCents(monthlyTarget),minimumTotal);
  if(![...balances.values()].some((balance)=>balance>0))return {months:0,paidOffMonths,minimumTotal};
  if(budget<=0)return {months:null,paidOffMonths,minimumTotal};
  let months=0;
  for(;months<600;months+=1){
    for(const debt of debts){
      const current=balances.get(debt.id)||0;
      const interest=roundedDivision(current*HouseholdMath.toBasisPoints(debt.apr||"0"),120000);
      balances.set(debt.id,current+interest);
    }
    let remaining=budget;
    for(const debt of debts){
      const current=balances.get(debt.id)||0;
      const payment=Math.min(current,minimums.get(debt.id)||0,remaining);
      balances.set(debt.id,current-payment);
      remaining-=payment;
      if(current-payment===0&&paidOffMonths[debt.id]===undefined)paidOffMonths[debt.id]=months+1;
    }
    const order=debts.slice().sort((a,b)=>(balances.get(a.id)||0)-(balances.get(b.id)||0));
    for(const debt of order){
      if(remaining<=0)break;
      const current=balances.get(debt.id)||0;
      const payment=Math.min(current,remaining);
      balances.set(debt.id,current-payment);
      remaining-=payment;
      if(current-payment===0&&paidOffMonths[debt.id]===undefined)paidOffMonths[debt.id]=months+1;
    }
    if([...balances.values()].every((balance)=>balance<=0))return {months:months+1,paidOffMonths,minimumTotal};
    if(remaining===budget&&months>0)break;
  }
  return {months:null,paidOffMonths,minimumTotal};
}
function debtScreen() {
  const m = metrics();
  const allDebts = visibleAccounts((a) => a.kind === "liability");
  const debts = allDebts.slice().sort((a,b) => debtSort === "highest-rate" ? HouseholdMath.toBasisPoints(b.apr || "0.00") - HouseholdMath.toBasisPoints(a.apr || "0.00") : debtSort === "largest" ? toCents(b.shownBalance)-toCents(a.shownBalance) : toCents(a.shownBalance)-toCents(b.shownBalance));
  const payoffDebts = debts;
  const selectedTarget = payoffDebts.filter((account) => toCents(account.shownBalance) > 0)
    .sort((a, b) => toCents(a.shownBalance) - toCents(b.shownBalance))[0];
  const targetDebt = selectedTarget;
  const rolledMinimums = sumMoney(payoffDebts.filter((debt) => toCents(debt.shownBalance) <= 0).map((debt) => fromCents(HouseholdMath.shareCents(minimumPaymentInfo(debt).amountCents,debt.owner,view,jointShare))));
  const targetMinimumInfo=targetDebt?minimumPaymentInfo(targetDebt):{amountCents:0,estimated:false,missing:false,noMinimum:false};
  const targetMinimum = fromCents(HouseholdMath.shareCents(targetMinimumInfo.amountCents,targetDebt?.owner,view,jointShare));
  const totalDebt = amount(debts);
  const monthlyMinimums = m.monthlyDebtPayments;
  const debtIncomeLabel = `${cad(m.monthlyDebtPayments)} monthly minimum payments ÷ ${cad(m.grossMonthly)} estimated gross monthly income = ${pct(m.dti,1)}`;
  const suggestedTarget=suggestedDebtMonthlyTarget();
  const monthlyTarget=state.debtPlanMonthlyTarget===undefined?suggestedTarget:Math.max(0,Number(state.debtPlanMonthlyTarget)||0);
  const snowballExtra=Math.max(0,subtractMoney(monthlyTarget,monthlyMinimums));
  const projection=simulateSnowball(payoffDebts,monthlyTarget);
  const debtFreeMonths=projection.months;
  const debtFreeDate=debtFreeMonths===0?"Debt-free today":debtFreeMonths?projectedMonth(debtFreeMonths):"Not available";
  return `${pageHeading("Make a plan for what you owe", "Debt Snowball", "Pay every minimum, focus extra money on the smallest balance, then roll that payment to the next debt.", `<button class="button" data-action="transaction-add">Record payment</button><button class="button" data-screen="balance">Manage accounts</button><button class="button" data-subpage="credit-score">Credit Score</button><button class="button primary" data-action="debt-tip">How this works</button>`)}
    <div class="notice">Estimated household debt-free date: <strong>${esc(debtFreeDate)}</strong>${debtFreeMonths?` using a monthly target of ${cad(monthlyTarget)}, entered or estimated minimums, and current APRs; future rate or balance changes will update the estimate.`:"."}${monthlyTarget<monthlyMinimums?` The target is below the known minimums, so the estimate uses ${cad(monthlyMinimums)}.`:""}</div>
    ${sectionCard("Projected payoff month", "Estimates apply entered or estimated minimums, with extra directed to the smallest balance. Dates update as recorded balances change.", `<div class="metric-list">${debts.map((debt)=>{const month=projection.paidOffMonths[debt.id];const deadlineMonths=debt.deadlineDate?Math.max(0,Math.ceil(dayDiff(debt.deadlineDate)/30.4375)):null;const missesDeadline=deadlineMonths!==null&&month>deadlineMonths;return `<div class="metric-row ${missesDeadline?"overdue":""}"><span><strong>${esc(debt.name)}</strong><small>${cad(debt.shownBalance)} remaining${debt.deadlineDate?` · deadline ${dateLabel(debt.deadlineDate)}`:""}</small></span><strong>${debt.shownBalance<=0?"Paid off":month!==undefined?projectedMonth(month):"Not available"}${missesDeadline?` · Deadline at risk`:""}</strong></div>`;}).join("")}</div>`) }
    <div class="grid stats-grid">${statCard("Total debt", cad(totalDebt), `${debts.length} tracked accounts`, "⌁", `${cad(totalDebt)} outstanding`)}${statCard("Monthly minimums", cad(monthlyMinimums), m.missingMinimums.length ? `${m.missingMinimums.length} debt(s) need a minimum payment` : m.estimatedMinimums.length ? `${m.estimatedMinimums.length} card minimum(s) estimated` : "Includes minimums for every debt", "↘", `${cad(monthlyMinimums)} minimum payments${m.estimatedMinimums.length?`; ${m.estimatedMinimums.length} estimated from card balances`:""}${m.missingMinimums.length?`; incomplete until ${m.missingMinimums.length} missing amount(s) are entered`:""}`)}${statCard("Extra snowball amount", cad(snowballExtra), "Added to the current target debt", "↗", `${cad(snowballExtra)} planned extra payment`)}${statCard("Debt-to-Income Ratio", pct(m.dti,1), `Based on ${cad(m.grossMonthly)} estimated gross monthly income`, "÷", debtIncomeLabel)}</div>
    ${m.estimatedMinimums.length?`<div class="notice">Card minimums marked estimated may use current balance instead of statement balance, APR-based interest, and no known fees where statement details are missing. Check the card statement for the actual minimum.</div>`:""}
    ${m.missingMinimums.length ? `<div class="notice warning debt-attention">Needs attention: add the required minimum payment for ${m.missingMinimums.map((debt)=>esc(debt.name)).join(", ")}. The displayed total includes all known minimums and is incomplete until these are entered.</div>` : ""}
    ${sectionCard("Your snowball plan", "Smallest balance first. When a debt is cleared, its minimum payment rolls to the next target.", `<div class="snowball-controls"><label>Sort debts <select class="select" id="debtSort"><option value="snowball" ${debtSort==="snowball"?"selected":""}>Smallest balance (snowball)</option><option value="largest" ${debtSort==="largest"?"selected":""}>Largest balance</option><option value="highest-rate" ${debtSort==="highest-rate"?"selected":""}>Highest interest rate</option></select></label><label>Extra monthly debt amount <input class="input" id="snowballExtra" type="number" min="0" step="0.01" value="${snowballExtra.toFixed(2)}"></label><button class="button small primary" data-action="save-snowball">Save plan</button></div>${targetDebt ? `<div class="snowball-target"><span class="pill green">CURRENT TARGET</span><strong>${esc(targetDebt.name)}</strong><span>${cad(targetDebt.shownBalance)} remaining · ${targetMinimumInfo.estimated?`≈ ${cad(targetMinimum)} estimated minimum`:targetMinimumInfo.noMinimum?"No minimum payment":targetMinimumInfo.missing?"minimum not set":`${cad(targetMinimum)} minimum`} + ${cad(snowballExtra)} extra${rolledMinimums ? ` + ${cad(rolledMinimums)} rolled from paid-off debts` : ""} = ${cad(sumMoney([targetMinimum,snowballExtra,rolledMinimums]))} planned toward target</span></div>` : `<div class="notice">All non-mortgage debts are paid off. Keep the cash cushion and build your full emergency fund.</div>`}<div class="table-wrap"><table class="mobile-table">${tableHeader(["Order","Debt","Owed to / owner","Balance","Minimum","Paid down","Status"])}<tbody>${debts.length ? debts.map((debt,index)=>{    const beginning=sharedAmount(debt.startingBalance || debt.balance,debt.owner);const paid=Math.max(0,subtractMoney(beginning,debt.shownBalance));const progress=beginning?Math.min(100,paid/beginning*100):100;const current=debt.id===targetDebt?.id;const minimumInfo=minimumPaymentInfo(debt);const missing=minimumInfo.missing;const minimumAmount=fromCents(HouseholdMath.shareCents(minimumInfo.amountCents,debt.owner,view,jointShare));const minimumLabel=minimumInfo.estimated?`≈ ${cad(minimumAmount)} estimated`:minimumInfo.noMinimum?"No minimum":cad(minimumAmount);return `<tr class="${missing?"needs-attention":""}"><td data-label="Order"><span class="pill ${current?"green":""}">${/mortgage/i.test(debt.accountType||"")?"Later":`#${index+1}`}</span></td><td data-label="Debt"><strong>${esc(debt.name)}</strong><small class="muted" style="display:block;margin-top:3px">${esc(debt.accountType||"Debt")} · ${String(debt.apr||"0.00")}% APR</small></td><td data-label="Owed to / owner">${esc(debt.institution||"Personal loan")} · ${esc(displayName(debt.owner))}</td><td data-label="Balance" class="amount">${cad(debt.shownBalance)}</td><td data-label="Minimum">${missing?`<span class="pill red">Needs attention · <button class="table-action" data-edit-account="${esc(debt.id)}">Set minimum</button></span>`:minimumLabel}</td><td data-label="Paid down"><div class="progress"><span style="width:${progress}%"></span></div><small class="muted">${cad(paid)} paid · ${progress.toFixed(0)}%</small></td><td data-label="Status">${missing?`<span class="pill red">Minimum missing</span>`:current?`<span class="pill amber">Snowball target</span>`:debt.shownBalance<=0?`<span class="pill green">Paid off</span>`:`<button class="table-action" data-edit-account="${esc(debt.id)}">Edit</button>`}</td></tr>`}).join(""):`<tr><td colspan="7" class="empty-state">Add a debt to build your payoff plan.</td></tr>`}</tbody></table></div>`) }
    <div class="grid two-col">${debts.map((debt) => {
      const minimumInfo=minimumPaymentInfo(debt);
      const payment = fromCents(HouseholdMath.shareCents(minimumInfo.amountCents,debt.owner,view,jointShare));
      const months = projection.paidOffMonths[debt.id];
      const interest = fromCents(roundedDivision(toCents(debt.shownBalance) * HouseholdMath.toBasisPoints(debt.apr || "0.00"), 120000));
      const principal = Math.max(0, subtractMoney(payment, interest));
      const shownLimit = sharedAmount(debt.limit || 0, debt.owner);
      const amortizationCalculation = debt.amortizationMonths
        ? `Recorded schedule: ${months} months for a ${cad(debt.shownBalance)} balance.`
        : payment
          ? `${cad(debt.shownBalance)} balance ÷ ${cad(payment)} monthly payment ≈ ${months} months before future interest.`
          : "Enter a payment to estimate payoff time.";
      const minimumLabel=minimumInfo.estimated?`≈ ${cad(payment)} estimated`:minimumInfo.noMinimum?"No minimum payment":minimumInfo.missing?"Not set":cad(payment);
      return `<article class="card" style="padding:19px;margin-bottom:16px"><div class="account-head"><div><div class="account-name">${esc(debt.name)}</div><div class="account-sub">${esc(debt.institution||"Personal loan")} · ${esc(displayName(debt.owner))}</div></div><span class="pill ${HouseholdMath.toBasisPoints(debt.apr || "0.00") >= 1200 ? "red" : "amber"}">${String(debt.apr||"0.00")}% APR</span></div><div class="account-value">${cad(debt.shownBalance)}</div><div class="account-sub">${debt.accountType === "Credit card" ? `${cad(shownLimit)} credit limit · ${shownLimit?((debt.shownBalance / shownLimit) * 100).toFixed(0):0}% utilization` : debt.shownBalance<=0?"Paid in full":months?`Estimated payoff in ${months} months`:"Enter a payment to estimate payoff"}</div><div class="metric-list" style="padding:8px 0 0"><div class="metric-row"><span>Next due date</span><strong>${debt.dueDate?dateLabel(debt.dueDate):"Not set"}</strong></div><div class="metric-row"><span>Minimum payment</span><strong>${minimumLabel}</strong></div><div class="metric-row"><span>${term("Principal vs. Interest", "", payment ? `${cad(payment)} monthly payment = ${cad(principal)} principal + ${cad(interest)} estimated interest` : "Enter a payment to estimate the principal and interest split")}</span><strong>${payment ? `${cad(principal)} / ${cad(interest)}` : "Set payment"}</strong></div><div class="metric-row"><span>${term("Amortization", "", amortizationCalculation)}</span><strong>${months ? `${months} months` : "Not available"}</strong></div><div class="metric-row"><span></span><strong><button class="table-action" data-edit-account="${esc(debt.id)}">Edit debt details</button></strong></div></div></article>`;
    }).join("")}</div>
    ${sectionCard("How the snowball rolls", "Pay minimums on every debt, then aim your extra amount at the current target. Once it is paid off, its minimum joins your extra amount for the next smallest debt.", `<div class="notice">The snowball favors momentum, not lowest interest cost. Keep all required minimums current; compare the highest-rate view if reducing interest is your priority. Mortgage stays outside Baby Step 2.</div>`)}`;
}
function receiptItemCents(item) {
  if (Number.isSafeInteger(item.lineTotalCents)) return item.lineTotalCents;
  return amountCents(item, "amount");
}
function receiptForTransaction(transaction) {
  return (state.groceryReceipts || []).find((receipt) =>
    receipt.id === transaction?.receiptId || receipt.expenseTransactionId === transaction?.id);
}
function expenseAgreement(receipt) {
  const receiptCents = Number(receipt.receiptTotalCents ?? receipt.expenseTotalCents ?? 0);
  const ledger = state.transactions.find((item) => item.id === receipt.expenseTransactionId);
  const ledgerCents = ledger ? amountCents(ledger, "amount") : Number(receipt.ledgerTotalCents ?? receipt.expenseTotalCents ?? receiptCents);
  return { receiptCents, ledgerCents };
}
function agreementMarkup(receipt) {
  const agreement = expenseAgreement(receipt);
  return `<div class="receipt-check-numbers"><span>Receipt: ${cad(fromCents(agreement.receiptCents))}</span><span>Ledger: ${cad(fromCents(agreement.ledgerCents))}</span></div>`;
}
function babyStepsScreen(subpage = "expenses") {
  const receipts=state.groceryReceipts||[];
  const filteredReceipts=receipts.filter((receipt)=>
    !receiptSearch||`${receipt.merchant} ${(receipt.items||[]).map((item)=>item.name).join(" ")}`.toLowerCase().includes(receiptSearch.toLowerCase())
  ).sort((a,b)=>(b.date||"").localeCompare(a.date||""));
  const receiptMarkup=filteredReceipts.length?filteredReceipts.map((receipt)=>{
    const agreement=expenseAgreement(receipt);
    const matched=receipt.matched===true;
    const status=`<span class="pill ${matched?"green":""}">${matched?"Matched to bank file":"Not matched yet"}</span>`;
    const items=(receipt.items||[]).map((item)=>`<li><span><strong>${esc(item.name)}</strong> · ${Number(item.quantity||1)} × ${cad(fromCents(Number(item.unitPriceCents??receiptItemCents(item))))} · ${esc(categoryLabel(item.category||item.bucket||"Uncategorized"))} · <span class="pill">${esc(markLabel(item.classification))}</span></span><strong>${cad(fromCents(receiptItemCents(item)))}</strong></li>`).join("");
    return `<article class="receipt-card"><div class="receipt-card-head"><div><strong>${esc(receipt.merchant)}</strong><div class="muted">${dateLabel(receipt.date)} · ${esc(displayName(receipt.owner||"Household"))} · ${esc(state.accounts.find((account)=>account.id===receipt.accountId)?.name||"Payment account")}</div></div>${status}</div><ul class="receipt-item-list">${items}</ul><div class="receipt-card-total"><strong>Receipt total ${cad(fromCents(agreement.receiptCents))}</strong>${agreementMarkup(receipt)}</div><div class="receipt-card-actions"><button type="button" class="button small" data-view-receipt="${esc(receipt.id)}">View expense details</button><button type="button" class="button small" data-action="receipt-match-toggle" data-receipt-id="${esc(receipt.id)}" data-matched="${matched?"true":"false"}">${matched?"Mark not matched":"Mark matched"}</button>${receipt.hasAttachment?`<a class="button small" href="/api/receipts/${encodeURIComponent(receipt.id)}/file" target="_blank" rel="noopener">Open original ${receipt.attachmentType==="application/pdf"?"PDF":"photo"}</a>`:'<span class="muted">No receipt file attached</span>'}</div></article>`;
  }).join(""):`<div class="empty-state">${receipts.length?"No saved expenses match your search.":"No itemized expenses yet. Add one by hand or upload a receipt photo."}</div>`;
  const taxReceipts = (state.taxDeductions || []).filter((item) => relevantOwner(item.owner) > 0);
  const taxYears=[...new Set(taxReceipts.map((item)=>item.date.slice(0,4)))].sort((a,b)=>b.localeCompare(a));
  const taxRows=taxYears.map((year)=>`<h3>${esc(year)}</h3><div class="table-wrap"><table class="mobile-table">${tableHeader(["Date","Merchant","Category","Owner","Tag","Amount"])}<tbody>${taxReceipts.filter((item)=>item.date.startsWith(year)).map((item)=>`<tr><td>${dateLabel(item.date)}</td><td>${esc(item.merchant)}</td><td>${esc(item.category)}</td><td>${esc(displayName(item.owner))}</td><td>${esc(item.tag)}</td><td class="amount">${cad(sharedAmount(item.amount,item.owner))}</td></tr>`).join("")}</tbody></table></div>`).join("");
  if (subpage === "receipts") {
    return `${pageHeading("Proof attached to the books","Receipts","Capture or review receipt proof. Saved expenses remain the same records used in Expenses, Smart Ledger, and Budgeting.",`<button class="button" data-action="tax-export">↓ Export tax CSV</button><button class="button primary" data-action="receipt-scan">＋ Upload / take receipt photo</button><button class="button" data-action="receipt-manual">Add expense by hand</button>`)}
      ${sectionCard("Saved receipt proof","Original image or PDF files open from their expense record.",`<div class="filter-row"><input class="input search-input" id="receiptSearch" placeholder="Search store or item…" value="${esc(receiptSearch)}"></div>${receiptMarkup}`)}
      ${sectionCard("Tax receipts","Deductible records organized by year.",taxRows || `<div class="empty-state">No deductible receipts are tagged in this view.</div>`)}`;
  }
  return `${pageHeading("Itemized expense records","Expenses","One record is shared with the ledger and budget; categories and needs/wants marks apply per item.",`<button class="button" data-action="merchant-rules">Merchant rules</button><button class="button" data-action="receipt-manual">+ Add expense by hand</button>`)}
    ${classificationReviewMarkup()}${stockMarkup()}${classificationChangesMarkup()}
    ${sectionCard("Itemized expenses","Each line item keeps its category, needs/wants mark, and proof status.",`<div class="filter-row"><input class="input search-input" id="receiptSearch" placeholder="Search store or item…" value="${esc(receiptSearch)}"><button class="button small" data-action="receipt-manual">Add by hand</button><button class="button small" data-action="receipt-scan">Upload / take photo</button></div>${receiptMarkup}`)}`;
}
function expensesScreen() { return babyStepsScreen("expenses"); }
function receiptsScreen() { return babyStepsScreen("receipts"); }
function investmentsScreen() {
  const accounts = visibleAccounts((a) => a.kind === "investment");
  const contributions = visibleTransactions().filter((transaction) => transaction.category === "Investment contribution");
  const openingContributions = (state.openingInvestmentContributions || []).filter((entry) => relevantOwner(entry.owner) > 0);
  const totalContributed = sumMoney([
    ...contributions.map((transaction) => transaction.shownAmount),
    ...openingContributions.map((entry) => sharedAmount(fromCents(entry.amountCents), entry.owner))
  ]);
  const contributionRows = [
    ...contributions.map((transaction) => ({
      date:transaction.date,
      account:state.accounts.find((account)=>account.id===transaction.targetAccountId)?.accountType || transaction.account || "Investment account",
      owner:transaction.owner,
      amount:transaction.shownAmount,
      opening:false
    })),
    ...openingContributions.map((entry) => ({
      date:entry.date || "",
      account:state.accounts.find((account)=>account.id===entry.accountId)?.accountType || "Investment account",
      owner:entry.owner,
      amount:sharedAmount(fromCents(entry.amountCents), entry.owner),
      opening:true
    }))
  ].sort((a, b) => b.date.localeCompare(a.date)).map((entry) =>
    `<tr><td>${entry.date ? dateLabel(entry.date) : "Opening amount"}</td><td>${esc(entry.account)}${entry.opening ? `<small class="muted" style="display:block">Already contributed</small>` : ""}</td><td>${esc(displayName(entry.owner))}</td><td class="amount">${cad(entry.amount)}</td></tr>`
  ).join("");
  const types = [["TFSA", "Tax-Free Savings (TFSA)"], ["RRSP", "Retirement Savings (RRSP)"], ["FHSA", "First Home Savings (FHSA)"], ["Non-Registered", "Non-Registered"]];
  const placeholders = types.filter(([type]) => !state.accounts.some((account) => account.kind === "investment" && !account.closed && account.accountType === type));
  return `${pageHeading("Build long-term savings", "Investments", "Track contributions only. Investment performance and returns are not calculated or shown.", `<button class="button" data-action="opening-contribution-add">Record already contributed</button><button class="button primary" data-action="contribution-add">+ Add contribution</button>`)}
    <div class="grid stats-grid">${statCard("Contributed", cad(totalContributed), "Recorded investment contributions in this view", "◉", `${cad(totalContributed)} in contribution ledger records`)}</div>
    ${sectionCard("Investment setup","These placeholders are not accounts. Enter your own room figures; $0.00 is a starting value, not verified CRA room.", `<div class="metric-list">${placeholders.map(([type, label]) => `<div class="metric-row"><span><strong>${esc(label)}</strong><small>Setup placeholder · ${cad(0)} contributed</small></span><label>Room <input class="input investment-room" type="number" min="0" step="0.01" data-type="${esc(type)}" value="${fromCents(Number(state.investmentRooms?.[type] || 0)).toFixed(2)}"></label><button class="button small" data-action="investment-setup" data-type="${esc(type)}">Set up account</button></div>`).join("") || `<div class="empty-state">All investment types have been set up.</div>`}</div>${placeholders.length ? `<button class="button small primary" data-action="investment-rooms-save">Save room figures</button>` : ""}`)}
    ${sectionCard("Investment accounts","Contribution totals come from ledger records; room values are entered by the owner.",`<div class="metric-list">${accounts.map((account)=>{
      const accountContributions=contributions.filter((transaction)=>transaction.targetAccountId===account.id);
      const openingForAccount=openingContributions.filter((entry)=>entry.accountId===account.id);
      const contributed=sumMoney([
        ...accountContributions.map((transaction)=>transaction.shownAmount),
        ...openingForAccount.map((entry)=>sharedAmount(fromCents(entry.amountCents), entry.owner))
      ]);
      const room=cad(sharedAmount(account.contributionRoom || 0,account.owner));
      return `<div class="metric-row"><span><strong>${esc(account.accountType || account.name)}</strong><small>${esc(account.name)} · ${esc(displayName(account.owner))} · ${accountContributions.length + openingForAccount.length} contribution(s)</small></span><span class="amount">${cad(contributed)} contributed · ${esc(room)} room remaining</span></div>`;
    }).join("") || `<div class="empty-state">Add investment accounts from Balance Sheet.</div>`}</div>`) }
    ${sectionCard("Contribution history","Regular contributions are transfers in Smart Ledger; opening amounts are history only. Both appear in contributed totals.",`<div class="table-wrap"><table class="mobile-table">${tableHeader(["Date","Account","Owner","Amount"])}<tbody>${contributionRows || `<tr><td colspan="4" class="empty-state">No investment contributions recorded.</td></tr>`}</tbody></table></div>`)}`;
}
const categoryPlanDefaults = [
  { id: "Housing", share: "Needs", weight: 3500 },
  { id: "Utilities", share: "Needs", weight: 800 },
  { id: "Food — Needs", share: "Needs", weight: 2500 },
  { id: "Transportation", share: "Needs", weight: 1000 },
  { id: "Insurance", share: "Needs", weight: 500 },
  { id: "Health & Personal Care", share: "Needs", weight: 700 },
  { id: "Family & Childcare", share: "Needs", weight: 1000 },
  { id: "Food — Wants", share: "Wants", weight: 2500 },
  { id: "Entertainment & Leisure", share: "Wants", weight: 3500 },
  { id: "Miscellaneous / Irregular", share: "Wants", weight: 4000 },
  { id: "Debt Repayment", share: "Debt Repayment", weight: 10000 },
  { id: "Savings & Investments", share: "Savings & Investments", weight: 10000 }
];
function categoryGroup(category, merchant) {
  const group = HouseholdMath.budgetCategoryFor(category, merchant);
  return group === "Food — Needs" || group === "Food — Wants" ? "Food" : group;
}
function categoryPlanModel() {
  const transactions = monthlyBudgetTransactions();
  const incomeCents = monthlyBudgetIncomeCents(transactions);
  const targetRows = HouseholdMath.calculateBudgetPlan(state.budget, incomeCents, {}, 1, 1).rows;
  const payShares = Object.fromEntries(PAY_ALLOCATION_FIELDS.map(([key, category]) =>
    [key, targetRows.find((row) => row.category === category)?.targetCents || 0]));
  const shareDollars = {
    Needs: payShares.Needs,
    Wants: payShares.Wants,
    "Debt Repayment": payShares["Debt Repayment"],
    "Savings & Investments": payShares.Savings + payShares.Investments
  };
  const weights = { ...Object.fromEntries(categoryPlanDefaults.map((row)=>[row.id,row.weight])), ...(state.categoryAllocations || {}) };
  const categories = HouseholdMath.CATEGORY_PLAN_CATEGORIES;
  const actual = Object.fromEntries(categories.map((id) => [id, 0]));
  for (const transaction of transactions) {
    if (transaction.type === "expense") {
      const total = amountCents(transaction, "amount");
      const splits = Array.isArray(transaction.splits) && transaction.splits.length &&
        transaction.splits.reduce((sum, split) => sum + amountCents(split, "amount"), 0) === total ? transaction.splits : null;
      if (splits) {
        const netSplits = splits.map((split) => {
          const gross = amountCents(split, "amount");
          const refund = Math.max(0, Math.min(gross, Number(split.refundedCents) || 0));
          return { ...split, amountCents: gross - refund };
        });
        const amounts = HouseholdMath.splitShares(netSplits, transaction.owner, view, jointShare,
          HouseholdMath.transactionNetExpenseCents(transaction, view, jointShare));
        netSplits.forEach((split, index) => {
          const group = categoryGroup(split.category || transaction.category, transaction.merchant);
          if (actual[group] !== undefined) actual[group] += amounts[index];
        });
      } else {
        const group = categoryGroup(transaction.category, transaction.merchant);
        if (actual[group] !== undefined) actual[group] += HouseholdMath.transactionNetExpenseCents(transaction, view, jointShare);
      }
    } else if (transaction.type === "transfer" && ["Debt repayment", "General savings", "Investment contribution"].includes(transaction.category)) {
      const group = categoryGroup(transaction.category, transaction.merchant);
      actual[group] += HouseholdMath.shareCents(amountCents(transaction, "amount"), transaction.owner, view, jointShare);
    }
  }
  const adjustments = Object.fromEntries(categories.map((id) => [id, 0]));
  for (const [category, cents] of Object.entries(state.categoryBudgetAdjustments || {})) {
    const id = category === "Food — Needs" || category === "Food — Wants" ? "Food" : category;
    if (adjustments[id] !== undefined) adjustments[id] += view === "Combined Household"
      ? Number(cents) : HouseholdMath.shareCents(Number(cents), "Joint", view, jointShare);
  }
  const legacyPlanned = Object.fromEntries(categories.map((id) => [id, 0]));
  const legacyPercentages = Object.fromEntries(categories.map((id) => [id, 0]));
  const sharePoints = {
    Needs: HouseholdMath.toBasisPoints(state.budget.find((item) => item.category === "Essentials")?.target || 0),
    Wants: HouseholdMath.toBasisPoints(state.budget.find((item) => item.category === "Fun / Wants")?.target || 0),
    "Debt Repayment": HouseholdMath.toBasisPoints(state.budget.find((item) => item.category === "Debt Payoff")?.target || 0),
    "Savings & Investments": HouseholdMath.toBasisPoints(state.budget.find((item) => item.category === "General Savings")?.target || 0) +
      HouseholdMath.toBasisPoints(state.budget.find((item) => item.category === "Investments / Wealth")?.target || 0)
  };
  categoryPlanDefaults.forEach((row) => {
    const peers = categoryPlanDefaults.filter((candidate)=>candidate.share===row.share);
    const groupTarget = shareDollars[row.share];
    const peersWeight = peers.reduce((sum,candidate)=>sum+Number(weights[candidate.id] ?? candidate.weight),0);
    const peerIndex = peers.indexOf(row);
    const before = peers.slice(0,peerIndex).reduce((sum,candidate)=>sum+roundedDivision(groupTarget*Number(weights[candidate.id] ?? candidate.weight),Math.max(1,peersWeight)),0);
    const baseCents = peerIndex===peers.length-1 ? groupTarget-before : roundedDivision(groupTarget*Number(weights[row.id] ?? row.weight),Math.max(1,peersWeight));
    const id = row.id.startsWith("Food — ") ? "Food" : row.id;
    legacyPlanned[id] += baseCents;
    legacyPercentages[id] += peersWeight
      ? sharePoints[row.share] * Number(weights[row.id] ?? row.weight) / peersWeight
      : peerIndex === peers.length - 1 ? sharePoints[row.share] : 0;
  });
  const derived = categories.map((id) => ({
    id, weight: Math.floor(legacyPercentages[id]), remainder: legacyPercentages[id] % 1
  }));
  const remainder = 10000 - derived.reduce((sum, row) => sum + row.weight, 0);
  derived.slice().sort((a, b) => b.remainder - a.remainder).slice(0, remainder).forEach((row) => { row.weight += 1; });
  const percentages = state.categoryPlanPercentages || Object.fromEntries(derived.map((row) => [row.id, row.weight]));
  const customAmounts = state.categoryPlanPercentages
    ? HouseholdMath.allocateBasisPointCents(incomeCents, categories.map((id) => percentages[id])) : null;
  const rows = categories.map((id, index) => {
    const plannedCents = (customAmounts ? customAmounts[index] : legacyPlanned[id]) + adjustments[id];
    return { id, weight: percentages[id], plannedCents, spentCents: actual[id], remainingCents: plannedCents - actual[id] };
  });
  return { rows, incomeCents };
}
function categoryPlanMarkup() {
  const model = categoryPlanModel();
  const over = model.rows.filter((row)=>row.remainingCents<0);
  const body = `<div class="table-wrap"><table class="mobile-table"><thead><tr><th>Category</th><th>Allocation of income</th><th>Planned</th><th>Spent</th><th>Remaining</th><th></th></tr></thead><tbody>${model.rows.map((row)=>`<tr><td data-label="Category"><strong>${esc(row.id)}</strong></td><td data-label="Allocation of income"><input class="input category-plan-weight" type="number" min="0" max="100" step="0.01" value="${(row.weight/100).toFixed(2)}" data-category-id="${esc(row.id)}" aria-label="${esc(row.id)} allocation percent"></td><td data-label="Planned" class="amount">${cad(fromCents(row.plannedCents))}</td><td data-label="Spent" class="amount">${cad(fromCents(row.spentCents))}</td><td data-label="Remaining" class="amount ${row.remainingCents<0?"overdue":""}">${row.remainingCents<0?`Over by ${cad(fromCents(-row.remainingCents))}`:cad(fromCents(row.remainingCents))}</td><td data-label="Action">${row.remainingCents<0&&view==="Combined Household"?`<button class="table-action" data-action="budget-cover" data-category-id="${esc(row.id)}">Cover overage</button>`:""}</td></tr>`).join("")}</tbody></table></div><div class="classification-bulk"><button type="button" class="button primary" data-action="category-plan-save">Save category allocations</button><span class="muted">Allocations must total 100% of ${cad(fromCents(model.incomeCents))} income received this month (including benefits).</span></div>`;
  const alerts = over.length ? `<div class="notice warning">${over.map((row)=>`${esc(row.id)} — over by ${cad(fromCents(-row.remainingCents))}`).join("<br>")}</div>` : "";
  return sectionCard("Category Plan", "Based on income received this month, including benefits; spending is organized by category.", `${alerts}${body}`);
}
function creditScoreScreen() {
  const entries = (state.creditScoreHistory || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const current = latestCreditScore();
  const cards = visibleAccounts((account) => account.kind === "liability" && /credit card/i.test(account.accountType || ""));
  const utilizationRows = cards.map((account) => {
    const limitCents = toCents(account.shownLimit ?? sharedAmount(account.limit || 0, account.owner));
    const balanceCents = toCents(account.shownBalance);
    const utilization = limitCents ? balanceCents / limitCents * 100 : 0;
    return `<div class="metric-row utilization-row"><span><strong>${esc(account.name)}</strong><small>${cad(account.shownBalance)} of ${cad(fromCents(limitCents))} · ${utilization.toFixed(1)}% used</small><span class="progress utilization-progress ${utilization > 30 ? "over" : ""}"><span style="width:${Math.min(100, utilization)}%"></span></span><small>30% line: ${cad(fromCents(Math.round(limitCents * .3)))}</small></span><strong>${utilization.toFixed(1)}%</strong></div>`;
  }).join("");
  const reminderRows = creditCardReminders(30);
  return `${pageHeading("Track what lenders may see", "Credit Score", "Record a score or review a clearly-labelled estimate. Estimates are not official credit scores.")}
    <div class="grid stats-grid">${statCard("Latest score", String(current.score), current.unavailable ? "No score or credit cards recorded" : `${current.estimated ? "Estimate — not your official score" : `Recorded ${dateLabel(current.date)}`} · ${current.direction}`, "◎", current.unavailable ? "No score recorded." : current.estimated ? `Estimate uses ${cad(fromCents(current.revolving))} revolving use, ${pct(current.utilization*100,1)} utilization, and ${current.onTimePayments} recorded on-time payment match(es); it is not an official score.` : `${current.score} recorded on ${dateLabel(current.date)}`)}</div>
    ${sectionCard("Score history", "Add scores from a bank app, Borrowell, or another source. Estimates are kept distinct from manual records.", `<form id="creditScoreForm" class="classification-bulk"><input class="input" name="score" type="number" min="300" max="900" required placeholder="Score"><input class="input" name="date" type="date" value="${householdDate()}" required><input class="input" name="source" required maxlength="80" placeholder="Source (e.g. bank app)"><button class="button primary">Add score</button></form><div class="metric-list">${entries.map((entry)=>`<div class="metric-row"><span><strong>${entry.score}</strong><small>${dateLabel(entry.date)} · ${esc(entry.source)}</small></span><span class="pill">Recorded</span></div>`).join("") || `<div class="empty-state">No manual scores recorded yet. The estimate is not an official score.</div>`}</div>`)}
    ${sectionCard("Per-card utilization", "A lower reported balance can help keep utilization in check. The 30% marker is a general reference, not a guarantee of a particular score.", `<div class="metric-list">${utilizationRows || `<div class="empty-state">No credit cards in this view.</div>`}</div>`)}
    ${sectionCard("Payment reminders", "Minimum payments remain due on every card; extra snowball payments go only to the current target.", `<div class="metric-list">${reminderRows.map((item)=>`<div class="metric-row"><span>${esc(item.text)}</span><strong>${dateLabel(item.date)}</strong></div>`).join("") || `<div class="empty-state">Add statement and due dates to credit-card accounts on Balance Sheet.</div>`}</div>`)}`;
}
function budgetingScreen() {
  if (budgetSubpage === "expenses") return expensesScreen();
  if (budgetSubpage === "receipts") return receiptsScreen();
  const content=cashflowScreen();
  const insertion=content.indexOf("</section>");
  const billAndGoalSections=`<div class="grid content-grid"><section class="card section-card"><div class="card-header"><div><h2>Repeating bills</h2><p>Active bills appear in What's Ahead; ending one preserves its history.</p></div><button class="button small primary" data-action="schedule-add-bill">+ Add bill</button></div>${recurringBillsMarkup()}</section><section class="card section-card"><div class="card-header"><div><h2>Pay-period pace</h2><p>Visual guidance only. It never blocks an expense or saving.</p></div></div>${budgetPaceMarkup()}</section></div><section class="card section-card"><div class="card-header"><div><h2>Savings goals</h2><p>Planning only—goals do not move money. Emergency fund suggestion uses recorded spending.</p></div><div class="heading-actions"><button class="button small" data-action="goal-add">+ Add goal</button><button class="button small primary" data-action="goal-add-emergency">+ Emergency fund</button></div></div>${goalsMarkup()}</section>`;
  const withCategoryPlan=insertion<0?`${content}${categoryPlanMarkup()}`:`${content.slice(0,insertion+"</section>".length)}${categoryPlanMarkup()}${content.slice(insertion+"</section>".length)}`;
  return `${withCategoryPlan}${personalWantsMarkup(true)}${billAndGoalSections}`;
}
function debtsScreen() {
  return debtSubpage === "credit-score" ? creditScoreScreen() : debtScreen();
}
function settingsScreen() {
  return `${pageHeading("Your household workspace", "Settings", "Manage names, budget shares, access, and your records.")}
    ${sectionCard("Household names", `${esc(state.household)} · ${esc(displayName("Partner A"))} · ${esc(displayName("Partner B"))}`, `<button class="button" data-action="profile-names">Edit names</button>`)}
    ${sectionCard("Budget shares", "The five shares must add up to 100%.", `<p>${esc(budgetSplitLabel())}</p><button class="button" data-action="budget">Edit budget shares</button>`)}
    ${sectionCard("Passcodes", "The shared workspace and Accountant use separate passcodes.", `<div class="modal-actions"><button class="button" data-action="workspace-passcode">Change workspace passcode</button><button class="button" data-action="accountant-passcode">Set or change Accountant passcode</button></div>`)}
    ${sectionCard("Your records", "Download a complete copy, restore a complete copy, or permanently clear the book.", `<div class="modal-actions"><button class="button" data-action="download-archive">Download everything</button><label class="button">Restore from a download <input id="restoreFile" type="file" accept=".zip,application/zip" hidden></label><button class="button" data-action="start-fresh">Start fresh</button></div><p id="restoreStatus" role="status"></p>`)}`;
}
function pageMarkup() {
  const page = app.querySelector("#pageContent");
  const content = {
    overview: overviewScreen,
    balance: balanceScreen,
    ledger: ledgerScreen,
    budgeting: budgetingScreen,
    debts: debtsScreen,
    investments: investmentsScreen,
    settings: settingsScreen
  }[screen]();
  const tabs = screen === "budgeting"
    ? [["overview", "Budget"], ["expenses", "Expenses"], ["receipts", "Receipts"]]
    : screen === "debts" ? [["overview", "Debt snowball"], ["credit-score", "Credit Score"]] : [];
  const selected = screen === "budgeting" ? budgetSubpage : debtSubpage;
  page.innerHTML = `${tabs.length ? `<nav class="page-tabs" aria-label="${screen === "budgeting" ? "Budgeting" : "Debts"} pages">${tabs.map(([id, label])=>`<button type="button" class="page-tab ${selected===id?"active":""}" data-subpage="${id}">${label}</button>`).join("")}</nav>` : ""}${content}`;
  labelOwnerOptions(page);
  if (screen === "debts" && debtSubpage !== "credit-score") {
    page.innerHTML=page.innerHTML.replace("Mortgage stays outside Baby Step 2.","All recorded debt balances are included in this estimate.");
    page.querySelectorAll("table.mobile-table tbody tr").forEach((row,index)=>{
      if(/mortgage/i.test(row.querySelector('[data-label="Debt"]')?.textContent||"")){
        const order=row.querySelector('[data-label="Order"] .pill');
        if(order)order.textContent=`#${index+1}`;
      }
    });
    const debts = visibleAccounts((account) => account.kind === "liability").slice().sort((a,b) =>
      debtSort === "highest-rate" ? HouseholdMath.toBasisPoints(b.apr || "0.00") - HouseholdMath.toBasisPoints(a.apr || "0.00") :
      debtSort === "largest" ? toCents(b.shownBalance) - toCents(a.shownBalance) : toCents(a.shownBalance) - toCents(b.shownBalance));
    page.querySelectorAll("article.card .account-head").forEach((head, index) => {
      const debt = debts[index];
      if (debt && /credit card/i.test(debt.accountType || "")) {
        head.closest("article").querySelector(".metric-list").insertAdjacentHTML("afterbegin", `<div class="metric-row"><span>Statement date</span><strong>${debt.statementDate ? dateLabel(debt.statementDate) : "Not set"}</strong></div>`);
      }
      if(debt){
        const account=state.accounts.find((item)=>item.id===debt.paidFromAccountId);
        const details=[debt.dueDay?`Due day: ${debt.dueDay}`:"",debt.paymentMethod?`Payment: ${debt.paymentMethod==="automatic"?"Automatic withdrawal":"Paid by hand"}`:"",account?`Paid from: ${account.name}`:"",debt.deadlineDate?`Deadline: ${dateLabel(debt.deadlineDate)}`:""].filter(Boolean);
        if(details.length)head.closest("article").querySelector(".metric-list").insertAdjacentHTML("afterbegin",`<div class="metric-row"><span>Reminders</span><strong>${esc(details.join(" · "))}</strong></div>`);
      }
    });
    const monthlyInput=page.querySelector("#snowballExtra");
    if(monthlyInput){
      monthlyInput.id="snowballMonthlyTarget";
      monthlyInput.value=String(Number(state.debtPlanMonthlyTarget??suggestedDebtMonthlyTarget()).toFixed(2));
      const label=monthlyInput.closest("label");
      if(label?.firstChild)label.firstChild.textContent="Monthly amount aimed at debt ";
      const suggestion=document.createElement("small");
      suggestion.className="muted debt-target-suggestion";
      suggestion.textContent=`Suggested from recent Debt Payoff + Investments pay assignments: ${cad(suggestedDebtMonthlyTarget())} per month. You can override it.`;
      monthlyInput.insertAdjacentElement("afterend",suggestion);
    }
  }
  bindPageEvents();
  rememberLiveFields(page);
  liveUiRevision += 1;
}

function modalMarkup() {
  if (modal?.type === "want-owner-edit") {
    const transaction = state.transactions.find((item) => item.id === modal.id);
    if (!transaction) return "";
    const items = transaction.splits?.length ? transaction.splits.map((item, index) => ({ item, index })) : [{ item:transaction, index:null }];
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><div class="modal-head"><h2>Whose want?</h2><button class="modal-close" data-action="modal-close" aria-label="Close">×</button></div><p>Changes affect personal allowances only, not account balances.</p>${items.filter(({item}) => item.classification === "Wants").map(({item,index}) => `<div class="want-owner-saved-row"><strong>${esc(item.name || item.category || transaction.merchant)}</strong>${wantOwnerSelect(transaction,item,index)}</div>`).join("")}<div class="modal-actions"><button type="button" class="button primary" data-action="modal-close">Done</button></div></section></div>`;
  }
  if (modal === "proposal-add") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>Propose a change</h2><p>A partner must approve before anything changes.</p><form id="proposalForm"><label>Description <textarea class="input" name="description" maxlength="1000" required></textarea></label><label>Change <select class="select" name="kind" id="proposalKind"><option value="classification">Move item between Needs and Wants</option><option value="category">Change expense category</option><option value="receipt-match">Mark receipt matched</option><option value="bill">Add repeating bill</option><option value="expense-amount">Correct expense amount</option><option value="expense-date">Correct expense date</option></select></label><div id="proposalFields"></div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Post proposal</button></div></form></section></div>`;
  }
  if (modal?.type === "restore-confirm") {
    const counts = (item) => `${item.records} records · ${item.accounts} accounts · ${item.receipts} receipts`;
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>Restore this copy?</h2><p><strong>Copy:</strong> ${esc(counts(modal.copy))}${modal.createdAt ? ` · ${esc(new Date(modal.createdAt).toLocaleString())}` : ""}</p><p><strong>Current book:</strong> ${esc(counts(modal.current))}</p><p class="notice">Restoring replaces the current book with this copy and cannot be undone. Your current passcodes and access will stay the same.</p><form id="restoreForm"><label>Workspace passcode <input class="input" type="password" name="passcode" required autocomplete="current-password"></label><p id="restoreError" role="alert"></p><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary" type="submit">Replace book with this copy</button></div></form></section></div>`;
  }
  if (modal === "workspace-passcode") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>Change workspace passcode</h2><form id="workspacePasscodeForm"><label>Current workspace passcode <input class="input" type="password" name="currentPasscode" required autocomplete="current-password"></label><label>New workspace passcode <input class="input" type="password" name="newPasscode" minlength="8" maxlength="128" required autocomplete="new-password"></label><p id="workspacePasscodeError" role="alert"></p><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary" type="submit">Change passcode</button></div></form></section></div>`;
  }
  if (modal === "profile-names") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>Edit display names</h2><p>Names are labels only; ownership and sign-in stay the same.</p><form id="profileNamesForm"><div class="form-row"><label>Partner A name</label><input class="input" name="partnerA" maxlength="40" value="${esc(displayName("Partner A"))}"></div><div class="form-row"><label>Partner B name</label><input class="input" name="partnerB" maxlength="40" value="${esc(displayName("Partner B"))}"></div><div class="form-row"><label>Household name</label><input class="input" name="household" maxlength="40" value="${esc(state.household)}"></div><p id="profileNamesError" role="alert"></p><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary" type="submit">Save names</button></div></form></section></div>`;
  }
  if (modal === "start-fresh") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>Start fresh?</h2><p>This deletes all accounts, records, expenses, receipts and attached files, debts, contributions, schedules, notes, tasks, history, and plan figures. This cannot be undone. Your household name, default budget shares, and Accountant passcode are kept.</p><div class="modal-actions"><button class="button" data-action="modal-close">Cancel</button><button class="button primary" data-action="start-fresh-confirm">Yes, wipe everything</button></div></section></div>`;
  }
  if (modal === "start-fresh-passcode") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>Confirm your workspace passcode</h2><p>Enter the workspace passcode to permanently wipe the household data.</p><form id="startFreshForm"><label>Workspace passcode <input class="input" type="password" name="passcode" required autocomplete="current-password"></label><p id="startFreshError" role="alert"></p><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary" type="submit">Wipe household data</button></div></form></section></div>`;
  }
  if (modal === "accountant-passcode") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>Set Accountant passcode</h2><p>A partner sets this before the first Accountant sign-in. A signed-in partner or Accountant can replace it later.</p><form id="accountantPasscodeForm"><label>New passcode <input class="input" type="password" name="passcode" minlength="8" maxlength="128" required autocomplete="new-password"></label><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Save passcode</button></div></form></section></div>`;
  }
  if (modal?.type === "message-edit") {
    const message = (state.accountantMessages || []).find((item) => item.id === modal.id);
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>${message ? "Edit" : "Add"} accountant message</h2><form id="accountantMessageForm"><label>Type <select class="select" name="kind"><option value="message" ${message?.kind !== "flag" ? "selected" : ""}>Message</option><option value="flag" ${message?.kind === "flag" ? "selected" : ""}>Flag</option></select></label><label>Record for a flag <select class="select" name="transactionId"><option value="">Choose a record</option>${state.transactions.map((transaction) => `<option value="${esc(transaction.id)}" ${message?.transactionId === transaction.id ? "selected" : ""}>${esc(transaction.merchant)} · ${dateLabel(transaction.date)} · ${cad(transaction.amount)}</option>`).join("")}</select></label><label>Title <input class="input" name="title" maxlength="120" required value="${esc(message?.title || "")}"></label><label>Message <textarea class="input" name="body" maxlength="2000" required>${esc(message?.body || "")}</textarea></label><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Save message</button></div></form></section></div>`;
  }
  if (modal?.type === "message-delete") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><h2>Delete this message?</h2><div class="modal-actions"><button class="button" data-action="modal-close">Cancel</button><button class="button primary" data-action="message-delete-confirm">Delete message</button></div></section></div>`;
  }
  if (modal?.type === "account-remove") {
    const account = state.accounts.find((item) => item.id === modal.id);
    if (!account) return "";
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="removeAccountTitle"><div class="modal-head"><div><div class="eyebrow">Remove account</div><h2 id="removeAccountTitle">Remove ${esc(account.name)}?</h2></div><button type="button" class="modal-close" data-action="modal-close" aria-label="Close">×</button></div><p>This permanently removes the account and its ${cad(account.balance)} balance from the Balance Sheet. Linked ledger entries, contributions, and receipts remain as history; their original account will no longer be available for balance adjustments. This cannot be undone.</p><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button type="button" class="button primary" data-action="account-remove-confirm">Remove account</button></div></section></div>`;
  }
  if (modal?.type === "transaction-delete") {
    const transaction = state.transactions.find((item) => item.id === modal.id);
    if (!transaction) return "";
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="deleteTransactionTitle"><div class="modal-head"><div><div class="eyebrow">Remove ledger entry</div><h2 id="deleteTransactionTitle">Remove ${esc(transaction.merchant)}?</h2></div><button type="button" class="modal-close" data-action="modal-close" aria-label="Close">×</button></div><p>${transaction.type === "transfer" && transaction.category === "Debt repayment" ? `This removes the ${cad(transaction.amount)} debt payment and restores that amount to both the cash account and the debt balance.` : `This removes the ${cad(transaction.amount)} entry and reverses its recorded account balance changes. Any pay allocation attached to the entry will also be removed.`}</p><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button type="button" class="button primary" data-action="transaction-delete-confirm">Remove entry</button></div></section></div>`;
  }
  if (modal?.type === "manual-transfer") {
    const transaction = state.transactions.find((item) => item.id === modal.id && item.manualTransfer);
    const accounts = state.accounts.filter((account) => !account.closed && ["cash", "investment"].includes(account.kind));
    const options = (selected) => `<option value="">Choose an account</option>${accounts.map((account) => `<option value="${esc(account.id)}" ${account.id === selected ? "selected" : ""}>${esc(account.name)} · ${esc(displayName(account.owner))}</option>`).join("")}`;
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true"><div class="modal-head"><div><div class="eyebrow">Manual ledger entry</div><h2>${transaction ? "Edit" : "Add"} transfer</h2></div><button type="button" class="modal-close" data-action="modal-close" aria-label="Close">×</button></div><p>Transfers between open cash and investment accounts are neutral. Use Debt payment for a debt.</p><form id="manualTransferForm"><div class="grid two-col"><div class="form-row"><label>From account</label><select class="select" name="sourceAccountId" required>${options(transaction?.sourceAccountId)}</select></div><div class="form-row"><label>To account</label><select class="select" name="targetAccountId" required>${options(transaction?.targetAccountId)}</select></div></div><div class="grid two-col"><div class="form-row"><label>Date</label><input class="input" type="date" name="date" required value="${esc(transaction?.date || householdDate())}"></div><div class="form-row"><label>Amount (CAD)</label><input class="input" type="number" min="0.01" step="0.01" name="amount" required value="${transaction?.amount ?? ""}"></div></div><div class="form-row"><label>Note (optional)</label><input class="input" name="note" maxlength="500" value="${esc(transaction?.note || "")}"></div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button type="submit" class="button primary">Save transfer</button></div></form></section></div>`;
  }
  if (modal?.type === "budget-cover") {
    const target = modal.target;
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="coverTitle"><div class="modal-head"><div><div class="eyebrow">Rebalance category plan</div><h2 id="coverTitle">Cover ${esc(target.id)} overage?</h2></div><button type="button" class="modal-close" data-action="modal-close" aria-label="Close">×</button></div><p>Move ${cad(fromCents(modal.deficit))} from categories with money remaining. The plan total remains ${cad(fromCents(modal.incomeCents))}.</p><div class="metric-list">${modal.donors.map(({ row, cents }) => `<div class="metric-row"><span>${esc(row.id)} · move ${cad(fromCents(cents))}</span><strong>Planned ${cad(fromCents(row.plannedCents))} → ${cad(fromCents(row.plannedCents - cents))}</strong></div>`).join("")}<div class="metric-row"><span>${esc(target.id)}</span><strong>Planned ${cad(fromCents(target.plannedCents))} → ${cad(fromCents(target.plannedCents + modal.deficit))}</strong></div></div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button type="button" class="button primary" data-action="budget-cover-confirm">Confirm rebalancing</button></div></section></div>`;
  }
  if (modal && modal.type === "split") {
    const transaction = state.transactions.find((t) => t.id === modal.splitId);
    if (!transaction) return "";
    const receipt = receiptForTransaction(transaction);
    const categories = classifyCategories;
    if (receipt?.items?.length) {
      const itemTotal = receipt.items.reduce((total, item) => total + receiptItemCents(item), 0);
      const transactionCents = amountCents(transaction, "amount");
      return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Line items</div><h2>Split this receipt by item</h2><p class="subtitle" style="margin-top:6px">${esc(transaction.merchant)} · ${cad(transaction.amount,2)}</p></div><button type="button" class="modal-close" data-action="modal-close">×</button></div><p class="muted">Each item keeps its own amount. Choose a category and need/want mark for each item. The item total must equal the expense total.</p><div id="splitLines">${receipt.items.map((item, index) => `<div class="split-line item-split-line"><span>${esc(item.name)}</span><strong>${cad(fromCents(receiptItemCents(item)))}</strong><select class="select split-item-category" data-index="${index}">${categories.map((category)=>`<option value="${esc(category)}" ${categoryLabel(item.category||"Food")===category?"selected":""}>${categoryLabel(category)}</option>`).join("")}</select><select class="select split-item-classification" data-index="${index}" aria-label="Need or want for ${esc(item.name)}"><option ${item.classification==="Essentials"?"selected":""}>Essentials</option><option ${item.classification==="Wants"?"selected":""}>Wants</option></select></div>`).join("")}</div><div class="notice ${itemTotal===transactionCents?"":"receipt-mismatch"}" id="splitTotal">Item total: ${cad(fromCents(itemTotal))} · Expense total: ${cad(fromCents(transactionCents))}${itemTotal===transactionCents?"":` · Difference: ${cad(fromCents(transactionCents-itemTotal))}`}</div><div class="form-row"><label>Reason for classification/category changes</label><input class="input" id="splitChangeReason" value="Updated in item split dialog" required></div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button type="button" class="button primary" data-action="split-save">Save item categories</button></div></section></div>`;
    }
    const lines = modal.lines || [{ category: transaction.category, amount: transaction.amount }, { category: "Miscellaneous / Irregular", amount: 0 }];
    const splitTotal = sumMoney(lines.map((line) => line.amount));
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Transaction details</div><h2>Split this transaction</h2><p class="subtitle" style="margin-top:6px">${esc(transaction.merchant)} · ${cad(transaction.amount,2)}</p></div><button type="button" class="modal-close" data-action="modal-close">×</button></div><div id="splitLines">${lines.map((line, index) => `<div class="split-line"><select class="select split-category" data-index="${index}">${categories.map((category)=>`<option ${categoryLabel(line.category)===category?"selected":""}>${category}</option>`).join("")}</select><input class="input split-amount" data-index="${index}" type="number" step="0.01" min="0" value="${Number(line.amount).toFixed(2)}"></div>`).join("")}</div><button type="button" class="button small" data-action="add-split">+ Add category</button><div class="form-row" style="margin-top:16px"><label><input id="saveRule" type="checkbox"> Save Merchant Rule for ${esc(transaction.merchant)}</label><div class="muted" style="font-size:10px;margin-top:5px">Remember this category preference for future imports.</div></div><div class="notice" id="splitTotal">Split total: ${cad(splitTotal)} · Transaction total: ${cad(transaction.amount,2)}</div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button type="button" class="button primary" data-action="split-save">Save split</button></div></section></div>`;
  }
  if (modal && modal.type === "account") {
    const account=state.accounts.find(item=>item.id===modal.id);
    const kinds=["Chequing","Savings","Emergency fund","TFSA","RRSP","FHSA","Non-Registered","Credit card","Line of credit","Car loan","Student loan","Mortgage","Personal loan"];
    const type=account?.accountType||account?.bucket||modal.accountType||"Chequing";
    const startingBalanceField = !account || account.kind === "liability"
      ? `<div class="form-row"><label>Starting balance (for payoff progress)</label><input class="input" name="startingBalance" type="number" min="0" step="0.01" value="${Number(account?.startingBalance ?? account?.balance ?? 0)}"></div>`
      : "";
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Household money</div><h2>${account?"Edit account or loan":"Add account or private loan"}</h2><p class="subtitle" style="margin-top:6px">Enter balances manually. Private loans can be named for the person you owe.</p></div><button class="modal-close" data-action="modal-close">×</button></div><form id="accountForm"><input type="hidden" name="id" value="${esc(account?.id||"")}"><div class="form-row"><label>Account or debt name</label><input class="input" name="name" required maxlength="80" placeholder="e.g. Loan from Alex" value="${esc(account?.name||"")}"></div><div class="grid two-col"><div class="form-row"><label>Type</label><select class="select" name="accountType">${kinds.map(item=>`<option ${item===type?"selected":""}>${item}</option>`).join("")}</select></div><div class="form-row"><label>Owner</label><select class="select" name="owner">${["Joint","Partner A","Partner B"].map(owner=>`<option ${owner===(account?.owner||"Joint")?"selected":""}>${owner}</option>`).join("")}</select></div></div><div class="form-row"><label>Bank or person owed (optional)</label><input class="input" name="institution" maxlength="80" placeholder="e.g. Alex" value="${esc(account?.institution||"")}"></div><div class="grid two-col"><div class="form-row"><label>Current balance (CAD)</label><input class="input" name="balance" type="number" min="0" step="0.01" required value="${Number(account?.balance||0)}"></div>${startingBalanceField}</div><div class="grid two-col">    <div class="form-row"><label>Interest rate (APR %)</label><input class="input" name="apr" type="text" inputmode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value="${esc(String(account?.apr ?? "0.00"))}"></div><div class="form-row"><label>Minimum monthly payment <span id="minimumRequiredHint"></span></label><input class="input" id="minimumPaymentInput" name="minimumPayment" type="number" min="0" step="0.01" value="${account?.minimumPayment ?? account?.monthlyPayment ?? ""}"></div></div><div class="grid two-col"><div class="form-row"><label>Credit limit (if applicable)</label><input class="input" name="limit" type="number" min="0" step="0.01" value="${Number(account?.limit||0)}"></div><div class="form-row"><label>Next due date (optional)</label><input class="input" name="dueDate" type="date" value="${esc(account?.dueDate||"")}"></div></div><div class="grid two-col"><div class="form-row"><label>Credit card statement date</label><input class="input" name="statementDate" type="date" value="${esc(account?.statementDate||"")}"></div><div class="form-row"><label>Contribution room remaining (optional)</label><input class="input" name="contributionRoom" type="number" min="0" step="0.01" value="${account?.contributionRoom ?? ""}"></div></div><div class="form-row"><label>Adjusted cost base (investment)</label><input class="input" name="acb" type="number" min="0" step="0.01" value="${Number(account?.acb||0)}"></div><div class="notice">For debts, the starting balance helps show progress as you update today’s balance. Mortgage is listed but kept outside the non-mortgage snowball target.</div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Save account</button></div></form></section></div>`;
  }
  if (modal === "contribution") {
    const investmentAccounts=state.accounts.filter((account)=>account.kind==="investment"&&!account.closed);
    const cashAccounts=state.accounts.filter((account)=>account.kind==="cash"&&!account.closed);
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Investment contribution</div><h2>Add contribution</h2><p class="subtitle">This creates one transfer record shared with Smart Ledger and Budgeting.</p></div><button class="modal-close" data-action="modal-close">×</button></div><form id="investmentContributionForm"><div class="form-row"><label>Investment account</label><select class="select" name="investmentAccountId" required>${investmentAccounts.map((account)=>`<option value="${esc(account.id)}">${esc(account.accountType||account.name)} · ${esc(displayName(account.owner))}</option>`).join("")}</select></div><div class="form-row"><label>Paid from</label><select class="select" name="cashAccountId" required>${cashAccounts.map((account)=>`<option value="${esc(account.id)}">${esc(account.name)} · ${esc(displayName(account.owner))}</option>`).join("")}</select></div><div class="grid two-col"><div class="form-row"><label>Amount (CAD)</label><input class="input" name="amount" type="number" min="0.01" step="0.01" required></div><div class="form-row"><label>Date</label><input class="input" name="date" type="date" value="${householdDate()}" required></div></div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Save contribution</button></div></form></section></div>`;
  }
  if (modal === "opening-contribution") {
    const investmentAccounts=state.accounts.filter((account)=>account.kind==="investment"&&!account.closed);
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Investment history</div><h2>Record an already contributed amount</h2><p class="subtitle">Adds to contribution history only; no account balance or cash account changes.</p></div><button type="button" class="modal-close" data-action="modal-close">×</button></div><form id="openingInvestmentContributionForm"><div class="form-row"><label>Investment account</label><select class="select" name="investmentAccountId" required>${investmentAccounts.map((account)=>`<option value="${esc(account.id)}">${esc(account.accountType||account.name)} · ${esc(displayName(account.owner))}</option>`).join("")}</select></div><div class="grid two-col"><div class="form-row"><label>Amount already contributed (CAD)</label><input class="input" name="amount" type="number" min="0.01" step="0.01" required></div><div class="form-row"><label>Date (optional)</label><input class="input" name="date" type="date"></div></div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Record opening amount</button></div></form></section></div>`;
  }
  if (modal === "card-credit") {
    const debts=state.accounts.filter((account)=>account.kind==="liability"&&!account.closed);
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Debt adjustment</div><h2>Record a card credit</h2><p class="subtitle">A statement credit reduces the selected debt; it is not income or spending.</p></div><button type="button" class="modal-close" data-action="modal-close">×</button></div><form id="cardCreditForm"><div class="form-row"><label>Card or debt account</label><select class="select" name="debtAccountId" required>${debts.map((account)=>`<option value="${esc(account.id)}">${esc(account.name)} · ${esc(displayName(account.owner))}</option>`).join("")}</select></div><div class="grid two-col"><div class="form-row"><label>Date</label><input class="input" name="date" type="date" required value="${householdDate()}"></div><div class="form-row"><label>Amount (CAD)</label><input class="input" name="amount" type="number" min="0.01" step="0.01" required></div></div><div class="form-row"><label>Description (optional)</label><input class="input" name="merchant" maxlength="100" value="Card cashback"></div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Save card credit</button></div></form></section></div>`;
  }
  if (modal === "transaction" || modal?.type === "transaction") {
    const transaction=modal.type==="transaction"?state.transactions.find(item=>item.id===modal.id):null;
    const today=householdDate();
    const categories=transaction?.type==="expense" ? classifyCategories : ["Salary","Debt repayment"];
    const typeOptions=transaction?`<option value="expense" ${transaction.type==="expense"?"selected":""}>Spending</option><option value="income" ${transaction.type==="income"?"selected":""}>Income</option><option value="debt" ${transaction.category==="Debt repayment"?"selected":""}>Debt payment</option>`:`<option value="income">Income</option><option value="debt">Debt payment</option>`;
    const currentAllocation=transaction?.payAllocationCents||allocatePayCents(toCents(transaction?.amount||0));
    const splitMode=transaction?.type==="income"&&transaction.payAllocationCents?"custom":"usual";
    const splitControls=`<div class="form-row" id="incomeSplitWrap" ${transaction&&transaction.type!=="income"?"hidden":""}><label>Income split</label><select class="select" name="incomeSplitMode"><option value="usual" ${splitMode==="usual"?"selected":""}>Usual split (current budget targets)</option><option value="savings">All to savings</option><option value="custom" ${splitMode==="custom"?"selected":""}>Custom</option></select><div id="customIncomeSplitWrap" ${splitMode==="custom"?"":"hidden"} class="grid two-col">${PAY_ALLOCATION_FIELDS.map(([key,label,field])=>`<label class="form-row">${esc(label)} (CAD)<input class="input" name="${field}" type="number" min="0" step="0.01" value="${fromCents(Number(currentAllocation[key]||0)).toFixed(2)}"></label>`).join("")}</div></div>`;
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Manual ledger entry</div><h2>${transaction?"Edit":"Add"} ${transaction?"ledger entry":"income or debt payment"}</h2><p class="subtitle" style="margin-top:6px">Expenses are added with item details and receipt proof. A repayment reduces cash and the selected debt.</p></div><button class="modal-close" data-action="modal-close">×</button></div><form id="transactionForm"><input type="hidden" name="id" value="${esc(transaction?.id||"")}"><div class="form-row"><label>Description or merchant</label><input class="input" name="merchant" required maxlength="100" placeholder="e.g. Paycheque" value="${esc(transaction?.merchant||"")}"></div><div class="grid two-col"><div class="form-row"><label>Entry type</label><select class="select" name="type">${typeOptions}</select></div><div class="form-row"><label>Amount (CAD)</label><input class="input" name="amount" type="number" min="0.01" step="0.01" required value="${transaction?.amount??""}"></div></div><div class="grid two-col"><div class="form-row"><label>Budget category</label><select class="select" name="category">${categories.map(category=>`<option ${category===categoryLabel(transaction?.category||"Food")?"selected":""}>${category}</option>`).join("")}</select></div><div class="form-row"><label>Date</label><input class="input" name="date" type="date" value="${esc(transaction?.date||today)}" required></div></div><div class="form-row"><label id="transactionAccountLabel">Account</label><select class="select" name="accountId" required>${state.accounts.filter(account=>account.kind==="cash").map(account=>`<option value="${esc(account.id)}" ${account.name===transaction?.account&&account.owner===transaction?.owner?"selected":""}>${esc(account.name)} · ${esc(displayName(account.owner))}</option>`).join("")}</select></div><div class="form-row" id="debtTargetWrap" ${transaction?.category==="Debt repayment"?"":"hidden"}><label>Debt being paid</label><select class="select" name="debtAccountId">${state.accounts.filter(account=>account.kind==="liability").map(account=>`<option value="${esc(account.id)}" ${account.id===transaction?.debtAccountId?"selected":""}>${esc(account.name)} · ${esc(displayName(account.owner))}</option>`).join("")}</select></div>${splitControls}<div class="notice">For future bills or paydays, use Cash flow → Add recurring item. Debt payments are transfers, not extra spending.</div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Save entry</button></div></form></section></div>`;
  }
  if (modal === "receipt-scan" || modal === "receipt-entry") {
    const accounts=state.accounts.filter((account)=>account.kind==="cash"||account.kind==="liability");
    const defaultAccount=accounts.find((account)=>account.owner===signedInUser&&account.kind==="cash")||accounts[0];
    const draft=receiptDraft||{merchant:"",date:householdDate(),receiptTotalCents:0,accountId:defaultAccount?.id||"",items:[]};
    const categories=classifyCategories;
    const itemTotal=draft.items.reduce((total,item)=>total+(Number.isSafeInteger(item.lineTotalCents)?item.lineTotalCents:Number(item.amountCents)||0),0);
    const initialTotal=Number.isSafeInteger(draft.receiptTotalCents)?draft.receiptTotalCents:itemTotal;
    const account=accounts.find((entry)=>entry.id===draft.accountId)||defaultAccount;
    const attachmentPreview=receiptAttachmentDraft?.type?.startsWith("image/")?`<img class="receipt-preview" src="${receiptAttachmentDraft.dataUrl}" alt="Original receipt photo preview">`:receiptAttachmentDraft?.type==="application/pdf"?`<div class="notice">PDF attached: ${esc(receiptAttachmentDraft.name)} · ${Math.ceil(receiptAttachmentDraft.bytes/1024)} KB</div>`:"";
    const status=receiptAttachmentDraft?.status||"Choose a receipt image for on-device OCR, or attach a PDF and enter items below.";
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal receipt-modal"><div class="modal-head"><div><div class="eyebrow">${modal==="receipt-scan"?"Receipt photo review":"Manual itemized expense"}</div><h2>${modal==="receipt-scan"?"Review receipt items":"Add an itemized expense"}</h2><p class="subtitle" style="margin-top:6px">Nothing is saved until you review the details and the cents match.</p></div><button class="modal-close" data-action="modal-close">×</button></div>${modal==="receipt-scan"?`<div class="drop-zone"><label for="receiptImage" class="button small">Take photo / choose image or PDF</label><input type="file" id="receiptImage" accept="image/*,application/pdf" capture="environment" hidden><div id="receiptOcrStatus" style="margin-top:9px">${esc(status)}</div>${attachmentPreview}</div>`:""}<form id="receiptForm"><div class="form-row" style="margin-top:15px"><label>Store or merchant</label><input id="receiptMerchant" class="input" maxlength="100" required value="${esc(draft.merchant)}"></div><div class="grid two-col"><div class="form-row"><label>Date</label><input id="receiptDate" class="input" type="date" required value="${esc(draft.date)}"></div><div class="form-row"><label>Payment account</label><select class="select" id="receiptAccount" required>${accounts.map((entry)=>`<option value="${esc(entry.id)}" ${entry.id===account?.id?"selected":""}>${esc(entry.name)} · ${esc(displayName(entry.owner))} · ${entry.kind==="liability"?"Credit card":"Cash"}</option>`).join("")}</select></div></div><div class="form-row"><label>Receipt total (CAD)</label><input id="receiptTotal" class="input" type="number" min="0.01" step="0.01" required value="${fromCents(initialTotal).toFixed(2)}"></div><div class="receipt-items-head"><strong>Line items · category and need/want mark</strong><button class="button small" type="button" data-action="receipt-add-item">+ Add item</button></div><div class="form-row"><label for="receiptApplyCategory">Apply category to all lines</label><select class="select" id="receiptApplyCategory"><option value="">Choose a category</option>${categories.map((category)=>`<option value="${esc(category)}">${categoryLabel(category)}</option>`).join("")}</select></div><div class="receipt-item-labels"><span>Item</span><span>Qty</span><span>Price each</span><span>Line total</span><span>Category</span><span>Need / want</span><span></span></div><div id="receiptItems">${draft.items.map((item,index)=>{const suggestion=suggestMark(draft.merchant,item.name,item.category);return `<div class="receipt-item-row"><input class="input receipt-item-name" aria-label="Item name" maxlength="120" required value="${esc(item.name)}" placeholder="Item"><input class="input receipt-item-quantity" aria-label="Quantity" type="number" min="1" max="999" step="1" required value="${Number(item.quantity||1)}" placeholder="Qty"><input class="input receipt-item-price" aria-label="Price per item" type="number" min="0" step="0.01" required value="${fromCents(Number(item.unitPriceCents??item.amountCents??0)).toFixed(2)}" placeholder="Price each"><output class="receipt-line-total">${cad(fromCents(Number(item.lineTotalCents??item.amountCents??0)))}</output><select class="select receipt-item-category" aria-label="Item category">${categories.map((category)=>`<option value="${category}" ${category===categoryLabel(item.category||suggestion.category)?"selected":""}>${categoryLabel(category)}</option>`).join("")}</select><select class="select receipt-item-classification" aria-label="Need or want mark"><option ${item.classification==="Essentials"||(!item.classification&&suggestion.classification==="Essentials")?"selected":""}>Essentials</option><option ${item.classification==="Wants"||(!item.classification&&suggestion.classification==="Wants")?"selected":""}>Wants</option></select><button class="button small" type="button" data-remove-receipt-item="${index}" aria-label="Remove item">×</button><small class="classification-suggestion">Suggestion: ${esc(item.classificationSource||suggestion.source)} · ${esc(item.classificationConfidence||suggestion.confidence)}</small></div>`;}).join("")||`<p class="muted" id="receiptEmpty">Add at least one line item.</p>`}</div><div class="receipt-total-check"><span>Items total: <strong id="receiptItemsTotal">${cad(fromCents(itemTotal))}</strong></span><span id="receiptDifference" role="status">Difference: ${cad(fromCents(initialTotal-itemTotal))}</span></div><div id="receiptValidation" class="notice ${initialTotal===itemTotal?"":"receipt-mismatch"}" role="alert">${initialTotal===itemTotal?"Item total and receipt total agree.":`Items are short by ${cad(fromCents(initialTotal-itemTotal))}. Saving is blocked until they agree.`}</div><div class="notice" style="margin-top:12px">Original photos and PDFs up to 1.5 MB are saved with the expense and can be reopened later. Photos are read on this device. Line totals use whole cents, and amount differences are never adjusted automatically.</div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary" type="submit">Save expense</button></div></form></section></div>`;
  }
  if (modal && modal.type === "receipt-view") {
    const receipt=(state.groceryReceipts||[]).find((item)=>item.id===modal.id);
    if(!receipt)return "";
    const receiptCents=Number(receipt.receiptTotalCents??receipt.expenseTotalCents??0);
    const matched=receipt.matched===true;
    const removeActions = modal.confirmDelete
      ? `<div class="notice receipt-mismatch" role="alert">Remove this expense, its line items, and its saved proof? Account totals will be recalculated. This cannot be undone from this screen.</div><div class="modal-actions"><button type="button" class="button" data-action="receipt-delete-cancel">Keep expense</button><button type="button" class="button primary" data-action="receipt-delete" data-receipt-id="${esc(receipt.id)}">Yes, remove expense & proof</button></div>`
      : `<div class="modal-actions"><button type="button" class="button" data-action="receipt-delete-ask" data-receipt-id="${esc(receipt.id)}">Remove expense & proof</button><button type="button" class="button primary" data-action="modal-close">Done</button></div>`;
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal receipt-modal"><div class="modal-head"><div><div class="eyebrow">Saved expense proof</div><h2>${esc(receipt.merchant)}</h2><p class="subtitle">${dateLabel(receipt.date)} · ${esc(displayName(receipt.owner||"Household"))}</p></div><button type="button" class="modal-close" data-action="modal-close">×</button></div><div class="receipt-card-actions"><strong>${matched?"Matched to bank file":"Not matched yet"}</strong><button type="button" class="button small" data-action="receipt-match-toggle" data-receipt-id="${esc(receipt.id)}" data-matched="${matched?"true":"false"}">${matched?"Mark not matched":"Mark matched"}</button></div><ul class="receipt-item-list">${(receipt.items||[]).map((item,index)=>`<li class="flag-card"><span>${esc(item.name)} · ${Number(item.quantity||1)} × ${cad(fromCents(Number(item.unitPriceCents??receiptItemCents(item))))} · ${esc(categoryLabel(item.category||item.bucket||"Uncategorized"))}</span><strong>${cad(fromCents(receiptItemCents(item)))}</strong><button type="button" class="button small" data-action="return-task-create" data-transaction-id="${esc(receipt.expenseTransactionId)}" data-item-index="${index}">Consider return</button></li>`).join("")}</ul>${agreementMarkup(receipt)}${receipt.hasAttachment?`<a class="button" href="/api/receipts/${encodeURIComponent(receipt.id)}/file" target="_blank" rel="noopener">Open original ${receipt.attachmentType==="application/pdf"?"PDF":"photo"}</a>`:""}${removeActions}</section></div>`;
  }
  if (modal === "connect") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Secure connection</div><h2>Connect a financial account</h2><p class="subtitle" style="margin-top:6px">Read-only data connections for your household workspace.</p></div><button class="modal-close" data-action="modal-close">×</button></div>${plaidConfigured ? `<div class="notice">Plaid is configured. Credentials and access tokens stay on the backend.</div><div class="form-row" style="margin-top:16px"><label>Connection environment</label><select class="select" style="width:100%" id="plaidEnvironment"><option>Sandbox</option><option>Limited Production</option></select></div><button class="button primary" style="width:100%" data-action="plaid-connect">Connect with Plaid</button><div id="plaidResult" class="muted" style="font-size:11px;margin-top:10px"></div>` : `<div class="notice warning">${plaidUnavailable ? "Plaid linking is not set up yet." : "Bank sync not connected. Plaid is not configured on this server (missing PLAID_CLIENT_ID or PLAID_SECRET)."}</div>`}<hr style="border:0;border-top:1px solid var(--line);margin:18px 0"><div class="account-head"><div><div class="account-name">Joint account duplicate shield</div><div class="account-sub">Mute duplicate account feeds when already linked by your partner.</div></div><button class="button small" data-action="toggle-muted">Mark as muted</button></div><div class="modal-actions"><button class="button" data-action="modal-close">Done</button></div></section></div>`;
  }
  if (modal === "connect-choice") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Add a financial account</div><h2>Connect an account</h2><p class="subtitle">Choose how you want to add an account.</p></div><button class="modal-close" data-action="modal-close" aria-label="Close choices">×</button></div><div class="connection-choices"><button class="button" data-action="connect-add-account"><strong>Add an account by hand</strong><span>Enter an account balance or loan details.</span></button><button class="button" data-action="connect-plaid-choice"><strong>Link a bank (Plaid)</strong><span>${plaidConfigured ? "Start a read-only bank connection." : "Check whether bank linking is available."}</span></button></div><div class="modal-actions"><button class="button" data-action="modal-close">Cancel</button></div></section></div>`;
  }
  if (modal === "schedule" || modal?.type === "schedule") {
    const item=modal?.type==="schedule"?state.schedule.find(entry=>entry.id===modal.id):null;
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Plan ahead</div><h2>${item?"Edit":"Add"} recurring income or a bill</h2></div><button class="modal-close" data-action="modal-close">×</button></div><form id="scheduleForm"><input type="hidden" name="id" value="${esc(item?.id||"")}"><div class="form-row"><label>Item name</label><input class="input" required name="name" placeholder="e.g. Paycheque or Internet" value="${esc(item?.name||"")}"></div><div class="grid two-col"><div class="form-row"><label>Type</label><select class="select" name="type"><option value="income" ${item?.type==="income"?"selected":""}>Payday / income</option><option value="bill" ${item?.type==="bill"?"selected":""}>Recurring bill</option></select></div><div class="form-row"><label>Amount (CAD)</label><input class="input" required name="amount" type="number" min=".01" step=".01" value="${item?.amount??""}"></div></div><div class="grid two-col"><div class="form-row"><label>Next date</label><input class="input" name="date" type="date" required value="${esc(item?.date||householdDate())}"></div><div class="form-row"><label>Owner</label><select class="select" name="owner">${["Joint","Partner A","Partner B"].map(owner=>`<option ${owner===(item?.owner||"Joint")?"selected":""}>${owner}</option>`).join("")}</select></div></div><div class="form-row"><label>Cadence</label><select class="select" name="cadence">${["Monthly","Bi-weekly","Semi-monthly"].map(cadence=>`<option ${cadence===(item?.cadence||"Monthly")?"selected":""}>${cadence}</option>`).join("")}</select></div><div class="notice">Expected items stay separate from actual balances until a matching deposit or bill clears.</div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Save item</button></div></form></section></div>`;
  }
  if (modal === "budget") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Household budget model</div><h2>Customize your target split</h2><p class="subtitle">Targets should add up to 100%.</p></div><button class="modal-close" data-action="modal-close">×</button></div><form id="budgetForm">${state.budget.map((item, index) => `<div class="form-row"><label>${esc(item.category)} (%)</label><input class="input budget-input" type="number" min="0" max="100" step="0.01" value="${item.target}" data-index="${index}" required></div>`).join("")}<div class="notice" id="budgetTotal">Total: 100%</div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Save targets</button></div></form></section></div>`;
  }
  if (modal?.type === "goal") {
    const goal=(state.goals||[]).find((item)=>item.id===modal.id);
    const emergency=goal?.emergency===true||modal.emergency===true;
    const suggestion=emergencyFundSuggested();
    const target=goal?.targetAmount??(emergency?suggestion.target??"":"");
    const suggestionText=suggestion.target===null?"Record expenses to calculate an emergency fund suggestion.":`About ${cad(suggestion.monthly)} a month in recorded spending, so 6 months is about ${cad(suggestion.target)}.${suggestion.days<30?" This early estimate will sharpen as records grow.":""}`;
    const linked=goal?.linkedAccountIds||[];
    const linkable=state.accounts.filter((account)=>!account.closed&&["cash","investment"].includes(account.kind));
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Goal planning</div><h2>${goal?"Edit":"Add"} savings goal</h2><p class="subtitle">Progress is informational; this does not move money.</p></div><button type="button" class="modal-close" data-action="modal-close">×</button></div><form id="goalForm"><input type="hidden" name="id" value="${esc(goal?.id||"")}"><div class="form-row"><label>Goal name</label><input class="input" name="name" maxlength="100" required value="${esc(goal?.name||(emergency?"Emergency fund":""))}"></div><div class="grid two-col"><div class="form-row"><label>Target amount (CAD)</label><input class="input" name="targetAmount" type="number" min=".01" step=".01" required value="${target}"></div><div class="form-row"><label>Target date (optional)</label><input class="input" name="targetDate" type="date" value="${esc(goal?.targetDate||"")}"></div></div><div class="grid two-col"><div class="form-row"><label>Goal owner</label><select class="select" name="owner">${["Joint","Partner A","Partner B"].map((owner)=>`<option ${owner===(goal?.owner||"Joint")?"selected":""}>${owner}</option>`).join("")}</select></div><div class="form-row"><label>Pay split share</label><select class="select" name="share"><option value="Savings" ${goal?.share!=="Investments"?"selected":""}>Savings</option><option value="Investments" ${goal?.share==="Investments"?"selected":""}>Investments / grow</option></select></div></div><label class="goal-emergency-toggle"><input type="checkbox" name="emergency" ${emergency?"checked":""}> Emergency fund goal</label><p class="muted">${suggestionText}</p><fieldset class="goal-account-links"><legend>Balances linked to this goal</legend>${linkable.map((account)=>`<label><input type="checkbox" name="linkedAccountIds" value="${esc(account.id)}" ${linked.includes(account.id)?"checked":""}> ${esc(account.name)} · ${esc(displayName(account.owner))}</label>`).join("")||`<span class="muted">Add an open cash or investment account to link a balance.</span>`}</fieldset><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Save goal</button></div></form></section></div>`;
  }
  if (modal === "receipt") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Tax vault</div><h2>Add a tax-deductible receipt</h2></div><button class="modal-close" data-action="modal-close">×</button></div><form id="taxReceiptForm"><div class="form-row"><label>Merchant</label><input class="input" name="merchant" required></div><div class="grid two-col"><div class="form-row"><label>Category</label><select class="select" name="category"><option>Medical</option><option>Childcare</option><option>Donations</option><option>Union/Work Dues</option></select></div><div class="form-row"><label>Amount (CAD)</label><input class="input" name="amount" required type="number" min=".01" step=".01"></div></div><div class="grid two-col"><div class="form-row"><label>Date</label><input class="input" name="date" type="date" value="${householdDate()}" required></div><div class="form-row"><label>Owner</label><select class="select" name="owner"><option>Partner A</option><option>Partner B</option><option>Joint</option></select></div></div><div class="form-row"><label>Receipt tag</label><input class="input" name="tag" placeholder="e.g. dental receipt"></div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Add receipt</button></div></form></section></div>`;
  }
  if (modal === "debt-help") {
    const debtMetrics=metrics();
    const missingMinimums = debtMetrics.missingMinimums.length > 0;
    const minimumMessage = missingMinimums
      ? `The total includes entered amounts and ${debtMetrics.estimatedMinimums.length} estimated card minimum(s). It is incomplete until every missing amount is entered.`
      : `The total includes entered minimums${debtMetrics.estimatedMinimums.length?` and ${debtMetrics.estimatedMinimums.length} estimated card minimum(s)`:""} for every tracked debt.`;
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal durable-help"><div class="modal-head"><div><div class="eyebrow">Debt payoff guide</div><h2>How the snowball works</h2></div><button class="modal-close" data-action="modal-close" aria-label="Close explanation">×</button></div><div class="help-content"><p>1. Keep the required minimum payments current on every debt.</p><p>2. Sort non-mortgage debts from the smallest balance to the largest. Put any extra monthly amount toward the smallest balance.</p><p>3. When a debt is fully paid, add its minimum payment to the extra amount aimed at the next debt. ${minimumMessage}</p><p>The snowball can build momentum, but paying the highest-interest debt first may cost less interest. Compare both views and keep enough cash for upcoming needs.</p></div><div class="modal-actions"><button class="button primary" data-action="modal-close">Got it</button></div></section></div>`;
  }
  if (modal === "balance") {
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Quarterly plan update</div><h2>Record an employer plan balance</h2></div><button class="modal-close" data-action="modal-close">×</button></div><form id="balanceForm"><div class="form-row"><label>Account</label><select class="select" name="id">${state.accounts.filter((a)=>a.kind==="investment").map((a)=>`<option value="${esc(a.id)}">${esc(a.name)} · ${esc(displayName(a.owner))}</option>`).join("")}</select></div><div class="grid two-col"><div class="form-row"><label>Market value (CAD)</label><input class="input" type="number" name="balance" min="0" step=".01" required></div><div class="form-row"><label>Adjusted Cost Base (CAD)</label><input class="input" type="number" name="acb" min="0" step=".01" required></div></div><div class="notice">Manual Group RRSP / ESOP balances are updated quarterly and do not affect daily chequing cash flow.</div><div class="modal-actions"><button type="button" class="button" data-action="modal-close">Cancel</button><button class="button primary">Save balance</button></div></form></section></div>`;
  }
  if (modal === "rules") {
    const form=(rule={},index="new")=>`<form class="merchant-rule-form" data-rule-index="${index}"><input class="input" name="merchant" placeholder="Merchant name" maxlength="100" required value="${esc(rule.merchant||"")}"><select class="select" name="category">${classifyCategories.map((category)=>`<option value="${esc(category)}" ${category===categoryLabel(rule.category||"Food")?"selected":""}>${esc(categoryLabel(category))}</option>`).join("")}</select><select class="select" name="classification"><option ${rule.classification!=="Wants"?"selected":""}>Essentials</option><option ${rule.classification==="Wants"?"selected":""}>Wants</option></select><button type="button" class="button small primary" data-action="rule-save">Save</button>${index==="new"?"":`<button type="button" class="button small" data-action="rule-delete">Delete</button>`}</form>`;
    return `<div class="modal-backdrop" data-action="backdrop"><section class="modal"><div class="modal-head"><div><div class="eyebrow">Auto-categorization</div><h2>Merchant rules</h2><p class="subtitle" style="margin-top:6px">Rules affect suggestions only; confirm a mark before it is treated as final.</p></div><button class="modal-close" data-action="modal-close">×</button></div><div class="merchant-rule-list">${state.merchantRules.map((rule,index)=>form(rule,index)).join("")||`<p class="muted">No merchant rules yet.</p>`}</div><h3>Add merchant rule</h3>${form()}<div class="modal-actions"><button class="button" data-action="modal-close">Done</button></div></section></div>`;
  }
  return "";
}

function prepareClientState(book) {
  for (const account of book.accounts || []) {
    for (const key of ["balance", "startingBalance", "minimumPayment", "monthlyPayment", "limit", "acb"]) {
      if (account[key] !== undefined && account[key] !== null) {
        account[`${key}Cents`] = amountCents(account, key);
        account[key] = fromCents(account[`${key}Cents`]);
      }
    }
    if (account.apr !== undefined && account.apr !== null) account.apr = HouseholdMath.fixedDecimal(String(account.apr), 2);
    if (account.allocation) {
      for (const key of Object.keys(account.allocation)) account.allocation[key] = HouseholdMath.fixedDecimal(String(account.allocation[key]), 2);
    }
  }
  for (const transaction of book.transactions || []) {
    transaction.amountCents = amountCents(transaction, "amount");
    transaction.amount = fromCents(transaction.amountCents);
    if (Array.isArray(transaction.splits)) transaction.splits = transaction.splits.map((split) => ({ ...split, amountCents: amountCents(split, "amount"), amount: fromCents(amountCents(split, "amount")) }));
  }
  for (const scheduled of book.schedule || []) {
    scheduled.amountCents = amountCents(scheduled, "amount");
    scheduled.amount = fromCents(scheduled.amountCents);
    if (scheduled.grossAmount !== undefined) {
      scheduled.grossAmountCents = amountCents(scheduled, "grossAmount");
      scheduled.grossAmount = fromCents(scheduled.grossAmountCents);
    }
  }
  for (const receipt of book.taxDeductions || []) {
    receipt.amountCents = amountCents(receipt, "amount");
    receipt.amount = fromCents(receipt.amountCents);
  }
  book.groceryReceipts = (book.groceryReceipts || []).map((receipt) => ({
    ...receipt,
    taxCents: amountCents(receipt, "tax"),
    tax: fromCents(amountCents(receipt, "tax")),
    items: (receipt.items || []).map((item) => ({ ...item, amountCents: amountCents(item, "amount"), amount: fromCents(amountCents(item, "amount")) }))
  }));
  (book.budget || []).forEach((item) => { item.target = HouseholdMath.fixedDecimal(String(item.target), 2); });
  book.debtPlanExtraMonthly ||= 0;
  book.debtPlanExtraMonthly = roundMoney(book.debtPlanExtraMonthly);
  markDemoRecords(book);
  return book;
}
async function loadState() {
  const response = await fetch("/api/state", { cache: "no-store" });
  if (response.status === 401) { signedInUser = ""; loginMarkup(); return; }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not load household data.");
  state = prepareClientState(result.state);
  profileNames = state.profileNames || {};
  signedInUser = result.user;
  try {
    const plaidStatus = await fetch("/api/plaid/status");
    const plaidResult = await plaidStatus.json();
    plaidConfigured = plaidStatus.ok && plaidResult.configured === true;
    plaidUnavailable = plaidResult.unavailable === true;
  } catch {
    plaidConfigured = false;
    plaidUnavailable = false;
  }
  render();
}
function render() {
  if (!signedInUser || !state) { loginMarkup(); return; }
  app.innerHTML = shellMarkup();
  pageMarkup();
  labelOwnerOptions(app);
  bindGlobalEvents();
  if (modal) bindModalEvents();
  rememberLiveFields(app);
  liveUiRevision += 1;
  if (liveRefreshDeferred) setTimeout(refreshWorkspace, 0);
}
function liveFieldValue(field) {
  if (field.type === "checkbox" || field.type === "radio") return String(field.checked);
  if (field.type === "file") return String(field.files?.length || 0);
  if (field.multiple && field.options) return JSON.stringify([...field.selectedOptions].map((option) => option.value));
  return field.value;
}
function rememberLiveFields(root) {
  root.querySelectorAll("input:not([type=hidden]), select, textarea").forEach((field) => {
    liveFieldSnapshots.set(field, liveFieldValue(field));
  });
}
function liveRefreshBlocked() {
  if (modal || liveFilePickerOpen || workspaceWritesInFlight) return true;
  const active = document.activeElement;
  if (active && (active.matches("input, select, textarea, [contenteditable]:not([contenteditable=false])") || active.isContentEditable)) return true;
  return [...app.querySelectorAll("input:not([type=hidden]), select, textarea")].some((field) =>
    !liveFieldSnapshots.has(field) || liveFieldSnapshots.get(field) !== liveFieldValue(field));
}
async function refreshWorkspace() {
  if (!signedInUser || !state || liveRefreshInFlight) return;
  if (liveRefreshBlocked()) { liveRefreshDeferred = true; return; }
  liveRefreshDeferred = false;
  liveRefreshInFlight = true;
  const actor = signedInUser;
  const uiRevision = liveUiRevision;
  const writeRevision = workspaceWriteRevision;
  const previousState = JSON.stringify(state);
  try {
    const response = await fetch("/api/state", { cache: "no-store" });
    if (actor !== signedInUser || uiRevision !== liveUiRevision ||
        writeRevision !== workspaceWriteRevision || liveRefreshBlocked() || previousState !== JSON.stringify(state)) {
      if (liveRefreshBlocked()) liveRefreshDeferred = true;
      return;
    }
    if (response.status === 401) {
      signedInUser = "";
      state = null;
      loginMarkup();
      showToast("Your session expired. Sign in again for updates.");
      return;
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not check for workspace updates.");
    if (actor !== signedInUser || uiRevision !== liveUiRevision ||
        writeRevision !== workspaceWriteRevision || liveRefreshBlocked() || previousState !== JSON.stringify(state)) {
      if (liveRefreshBlocked()) liveRefreshDeferred = true;
      return;
    }
    const incoming = prepareClientState(result.state);
    const current = prepareClientState(JSON.parse(previousState));
    liveRefreshErrorReported = false;
    if (result.user === actor && JSON.stringify(incoming) === JSON.stringify(current)) return;
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const scrollPositions = [...app.querySelectorAll(".table-wrap, .classification-review-list")].map((element) =>
      [element.scrollLeft, element.scrollTop]);
    const details = [...app.querySelectorAll("details")].map((element) => element.open);
    const sidebarOpen = app.querySelector("#sidebar")?.classList.contains("open");
    state = incoming;
    profileNames = state.profileNames || {};
    signedInUser = result.user;
    render();
    [...app.querySelectorAll("details")].forEach((element, index) => { if (details[index]) element.open = true; });
    [...app.querySelectorAll(".table-wrap, .classification-review-list")].forEach((element, index) => {
      if (scrollPositions[index]) [element.scrollLeft, element.scrollTop] = scrollPositions[index];
    });
    if (sidebarOpen) app.querySelector("#sidebar")?.classList.add("open");
    window.scrollTo(scrollX, scrollY);
  } catch (error) {
    if (!liveRefreshErrorReported) console.error("Live workspace updates are temporarily unavailable:", error);
    liveRefreshErrorReported = true;
  } finally {
    liveRefreshInFlight = false;
  }
}
function showToast(message) {
  document.querySelectorAll(".toast").forEach((toast)=>toast.remove());
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  const text = document.createElement("span");
  text.textContent = message;
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "toast-dismiss";
  dismiss.setAttribute("aria-label", "Dismiss message");
  dismiss.textContent = "×";
  dismiss.addEventListener("click", () => toast.remove());
  toast.append(text, dismiss);
  document.body.append(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>toast.remove(), 10000);
}
function bindGlobalEvents() {
  app.querySelectorAll(".sidebar [data-screen]").forEach((button)=>button.addEventListener("click",()=>{
    app.querySelector("#sidebar")?.classList.remove("open");
    navigateTo(button.dataset.screen);
  }));
  app.querySelectorAll(".sidebar [data-action], .topbar [data-action]").forEach((button)=>button.addEventListener("click",handleAction));
  app.querySelectorAll(".sidebar [data-modal]").forEach((button)=>button.addEventListener("click",()=>{
    modal = button.dataset.modal;
    render();
    bindModalEvents();
  }));
  app.querySelector("#viewSelect").addEventListener("change",(event)=>{view=event.target.value;localStorage.setItem("accountant-view",view);render();});
}
function bindPageEvents() {
  const page=app.querySelector("#pageContent");
  page.querySelector("#restoreFile")?.addEventListener("change", async (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const status = page.querySelector("#restoreStatus");
    input.disabled = true;
    status.textContent = "Reading and checking your backup. Nothing has been changed.";
    try {
      const backup = extractBackup(await file.arrayBuffer());
      const chunkSize = 500_000;
      const count = Math.ceil(backup.length / chunkSize);
      if (!count || count > 256) throw new Error("This backup is too large to restore.");
      const begin = await restoreRequest("begin", { count });
      for (let part = 0; part < count; part += 1) {
        const bytes = backup.subarray(part * chunkSize, (part + 1) * chunkSize);
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
        await restoreRequest("part", { id: begin.id, part, data: btoa(binary) });
        status.textContent = `Checking backup: ${part + 1} of ${count} parts uploaded. Nothing has been changed.`;
      }
      const preview = await restoreRequest("preview", { id: begin.id });
      if (!input.isConnected) return;
      modal = { type: "restore-confirm", id: begin.id, ...preview };
      render();
    } catch (error) {
      status.textContent = error.message || "Could not read the backup. Nothing was changed.";
      input.disabled = false;
      input.value = "";
    }
  });
  page.querySelectorAll("[data-screen]").forEach((button)=>button.addEventListener("click",()=>navigateTo(button.dataset.screen, button.dataset.creditScore ? "credit-score" : "overview")));
  page.querySelectorAll("[data-subpage]").forEach((button)=>button.addEventListener("click",()=>{
    navigateTo(screen, button.dataset.subpage);
  }));
  page.querySelectorAll("[data-action]").forEach((button)=>button.addEventListener("click",handleAction));
  page.querySelector("#returnTaskForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!data.get("item")) { showToast("Choose an expense item."); return; }
    const item = JSON.parse(String(data.get("item")));
    const response = await fetch("/api/return-tasks", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ ...item, returnBy:data.get("returnBy") || null }) });
    const result = await response.json();
    if (!response.ok) { showToast(result.error || "Could not create return task."); return; }
    state = result.state; render(); showToast("Return task added.");
  });
  page.querySelector("#homeStockForm")?.addEventListener("submit",async(event)=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    state.homeStock||=[];
    state.homeStock.unshift({id:crypto.randomUUID(),name:String(data.get("name")).trim(),quantity:Number(data.get("quantity")),expiryDate:String(data.get("expiryDate")||"")||null});
    if(await persist()){render();showToast("Home stock updated.");}
  });
  page.querySelector("#creditScoreForm")?.addEventListener("submit",async(event)=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const score=Number(data.get("score"));
    const date=String(data.get("date")||"");
    const source=String(data.get("source")||"").trim();
    if(!Number.isInteger(score)||score<300||score>900||!date||!source){showToast("Enter a score from 300 to 900, a date, and its source.");return;}
    state.creditScoreHistory||=[];
    state.creditScoreHistory.unshift({id:crypto.randomUUID(),score,date,source});
    if(await persist()){render();showToast("Credit score recorded.");}
  });
  page.querySelectorAll("[data-edit-account]").forEach((button)=>button.addEventListener("click",()=>{modal={type:"account",id:button.dataset.editAccount};render();bindModalEvents();}));
  page.querySelectorAll("[data-edit-schedule]").forEach((button)=>button.addEventListener("click",()=>{modal={type:"schedule",id:button.dataset.editSchedule};render();bindModalEvents();}));
  page.querySelectorAll("[data-edit-transaction]").forEach((button)=>button.addEventListener("click",()=>{modal={type:"transaction",id:button.dataset.editTransaction};render();bindModalEvents();}));
  page.querySelectorAll("[data-edit-transfer]").forEach((button)=>button.addEventListener("click",()=>{modal={type:"manual-transfer",id:button.dataset.editTransfer};render();}));
  page.querySelectorAll("[data-view-receipt]").forEach((button)=>button.addEventListener("click",()=>{modal={type:"receipt-view",id:button.dataset.viewReceipt};render();bindModalEvents();}));
  page.querySelectorAll("[data-modal]").forEach((button)=>button.addEventListener("click",()=>{
    modal=button.dataset.modal;
    render();
    bindModalEvents();
  }));
  page.querySelectorAll("[data-forecast-days]").forEach((button)=>button.addEventListener("click",()=>{forecastDays=Number(button.dataset.forecastDays);render();}));
  app.querySelectorAll("[data-split]").forEach((button)=>button.addEventListener("click",()=>{modal={type:"split",splitId:button.dataset.split};render();bindModalEvents();}));
  page.querySelector("#ledgerSearch")?.addEventListener("input",(event)=>{search=event.target.value;const cursor=event.target.selectionStart;pageMarkup();const input=app.querySelector("#ledgerSearch");input.focus();input.setSelectionRange(cursor,cursor);});
  page.querySelector("#categoryFilter")?.addEventListener("change",(event)=>{categoryFilter=event.target.value;pageMarkup();});
  [["kindFilter","kind"],["merchantFilter","merchant"],["ownerFilter","owner"],["accountFilter","account"]].forEach(([id,key])=>{
    page.querySelector(`#${id}`)?.addEventListener("change",(event)=>{ledgerFilters[key]=event.target.value;pageMarkup();});
  });
  page.querySelector("#debtSort")?.addEventListener("change",(event)=>{debtSort=event.target.value;pageMarkup();});
  page.querySelectorAll("[data-sort]").forEach((button)=>button.addEventListener("click",()=>{
    const key=button.dataset.sort;
    ledgerSort={key,direction:ledgerSort.key===key&&ledgerSort.direction==="asc"?"desc":"asc"};
    pageMarkup();
  }));
  page.querySelector("#receiptSearch")?.addEventListener("input",(event)=>{receiptSearch=event.target.value;const cursor=event.target.selectionStart;pageMarkup();const input=app.querySelector("#receiptSearch");input.focus();input.setSelectionRange(cursor,cursor);});
  page.querySelector("#jointShare")?.addEventListener("input",(event)=>{jointShare=Number(event.target.value);const label=event.target.parentElement.querySelector("strong");label.textContent=`${jointShare}%`;});
  page.querySelector("#jointShare")?.addEventListener("change",()=>{localStorage.setItem("accountant-joint-share",String(jointShare));render();});
  app.querySelectorAll(".term").forEach((item)=>{
    const positionPopover=()=>{
      if(window.innerWidth<=760)return;
      const rect=item.getBoundingClientRect();
      const popover=item.querySelector(".popover");
      const halfWidth=(popover.getBoundingClientRect().width||360)/2;
      const left=Math.max(halfWidth+12,Math.min(window.innerWidth-halfWidth-12,rect.left+rect.width/2));
      const below=rect.bottom+10;
      const height=popover.getBoundingClientRect().height||220;
      const top=below+height<window.innerHeight-8?below:Math.max(8,rect.top-height-10);
      popover.style.position="fixed";
      popover.style.left=`${left}px`;
      popover.style.top=`${top}px`;
      popover.style.transform="translateX(-50%)";
    };
    item.addEventListener("mouseenter",positionPopover);
    item.addEventListener("focus",positionPopover);
    item.addEventListener("click",()=>{item.classList.toggle("open");item.setAttribute("aria-expanded",item.classList.contains("open"));});
    item.addEventListener("keydown",(event)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();item.classList.toggle("open");}});
  });
}
async function handleAction(event) {
  const action = event.currentTarget.dataset.action;
  if (action === "want-owner-edit") { modal = { type:"want-owner-edit", id:event.currentTarget.dataset.transactionId }; render(); return; }
  if (action === "copy-accountant-summary") {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(accountantSummary());
      showToast("Household summary copied.");
    } catch (error) { showToast(error.message || "Could not copy the summary."); }
    return;
  }
  if (action === "proposal-add") { modal = action; render(); return; }
  if (action === "proposal-approve" || action === "proposal-decline") {
    const button = event.currentTarget;
    const id = button.dataset.id;
    const path = `proposals/${encodeURIComponent(id)}/${action === "proposal-approve" ? "approve" : "decline"}`;
    button.disabled = true;
    try {
      const response = await fetch(`/api/accountant-workflows/${path}`, { method:"POST", headers:{"Content-Type":"application/json"}, body:"{}" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not complete the accountant action.");
      state = result.state; render(); showToast(action === "proposal-approve" ? "Proposal approved and applied." : "Proposal declined.");
    } catch (error) { button.disabled = false; showToast(error.message || "Could not complete the accountant action."); }
    return;
  }
  if (receiptSaveInProgress && ["modal-close", "backdrop", "receipt-add-item", "receipt-scan", "receipt-manual"].includes(action)) {
    showToast("Please wait while the expense is saving.");
    return;
  }
  if (manualTransactionSaveInProgress && ["modal-close", "backdrop"].includes(action)) {
    showToast("Please wait while the entry is saving.");
    return;
  }
  if (action === "start-fresh" || action === "accountant-passcode" || action === "workspace-passcode" || action === "profile-names") {
    modal = action; render(); return;
  }
  if (action === "download-archive") {
    try {
      const pieces = [];
      const createdAt = new Date().toISOString();
      let offset = 0;
      let version;
      let total;
      do {
        const params = new URLSearchParams({ offset: String(offset), createdAt });
        if (version !== undefined) params.set("version", version);
        const response = await fetch(`/api/archive?${params}`);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not download the records package.");
        if (version !== undefined && (result.version !== version || result.total !== total)) throw new Error("The book changed during the download. Please download it again.");
        version = result.version;
        total = result.total;
        const binary = atob(result.data);
        const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
        if (result.next !== offset + bytes.length || result.next > total || !bytes.length) throw new Error("The backup download was incomplete. Please try again.");
        pieces.push(bytes);
        offset = result.next;
      } while (offset < total);
      const blob=new Blob(pieces, { type:"application/zip" });
      const link=document.createElement("a");
      link.href=URL.createObjectURL(blob);
      link.download="ferrer-accounting-records.zip";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      showToast("Complete backup, records, and receipt files downloaded. Your workspace was not changed.");
    } catch(error) {
      showToast(error.message||"Could not download the records package.");
    }
    return;
  }
  if (action === "schedule-add-bill") {
    modal={type:"schedule",typeValue:"bill"};render();bindModalEvents();return;
  }
  if (action === "schedule-end") {
    const bill=state.schedule.find((item)=>item.id===event.currentTarget.dataset.scheduleId&&item.type==="bill");
    if(!bill){showToast("Could not find that repeating bill.");return;}
    if(!window.confirm(`End ${bill.name}? Its history will be kept, and no future reminders will be shown.`))return;
    bill.active=false;bill.endedAt=householdDate();
    if(await persist()){render();showToast("Repeating bill ended. Its history was kept.");}
    return;
  }
  if (action === "goal-add" || action === "goal-add-emergency") {
    modal={type:"goal",emergency:action==="goal-add-emergency"};render();bindModalEvents();return;
  }
  if (action === "goal-edit") {
    modal={type:"goal",id:event.currentTarget.dataset.goalId};render();bindModalEvents();return;
  }
  if (action === "goal-end") {
    const goal=(state.goals||[]).find((item)=>item.id===event.currentTarget.dataset.goalId);
    if(!goal){showToast("Could not find that goal.");return;}
    goal.status="ended";goal.endedAt=householdDate();
    if(await persist()){render();showToast("Goal ended. Its progress history was kept.");}
    return;
  }
  if (action === "start-fresh-confirm") {
    modal = "start-fresh-passcode"; render(); return;
  }
  if (action === "message-add" || action === "message-edit") {
    modal = { type:"message-edit", id:event.currentTarget.dataset.messageId }; render(); return;
  }
  if (action === "message-delete-ask") {
    modal = { type:"message-delete", id:event.currentTarget.dataset.messageId }; render(); return;
  }
  if (action === "message-delete-confirm") {
    const response = await fetch(`/api/accountant-messages/${encodeURIComponent(modal.id)}`, { method:"DELETE" });
    const result = await response.json();
    if (!response.ok) { showToast(result.error || "Could not delete message."); return; }
    state = result.state; modal = ""; render(); showToast("Message deleted."); return;
  }
  if (action === "flag-status") {
    const response = await fetch("/api/accountant-flags", { method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ id:event.currentTarget.dataset.flagId, status:event.currentTarget.dataset.status }) });
    const result = await response.json();
    if (!response.ok) { showToast(result.error || "Could not update flag."); return; }
    state = result.state; render(); showToast("Flag updated."); return;
  }
  if (action === "history-show-more") {
    classificationHistoryLimit += 50;
    render();
    return;
  }
  if (action === "investment-setup") {
    modal = { type:"account", accountType:event.currentTarget.dataset.type }; render(); return;
  }
  if (action === "investment-rooms-save") {
    const rooms = { ...state.investmentRooms };
    for (const input of app.querySelectorAll(".investment-room")) {
      if (!input.value || !HouseholdMath.isNonNegativeDecimal(input.value, 2)) { showToast("Enter non-negative room amounts to the cent."); return; }
      rooms[input.dataset.type] = toCents(input.value);
    }
    state.investmentRooms = rooms;
    if (await persist()) { render(); showToast("Contribution room figures saved."); }
    return;
  }
  if (action === "learning") { learning=!learning;localStorage.setItem("accountant-learning",String(learning));render(); }
  if (action === "logout") { await fetch("/api/logout",{method:"POST"});signedInUser="";state=null;loginMarkup(); }
  if (action === "menu") app.querySelector("#sidebar").classList.toggle("open");
  if (action === "manage-accounts") {
    navigateTo("balance");
    app.querySelector("#accountManager")?.scrollIntoView({behavior:"smooth",block:"center"});
  }
  if (action === "modal-close") {modal="";render();}
  if (action === "backdrop" && event.target.classList.contains("modal-backdrop")) {modal="";render();}
  if (action === "connect-add-account") {modal={type:"account"};render();bindModalEvents();}
  if (action === "connect-plaid-choice") {modal="connect";render();bindModalEvents();}
  if (action === "add-split") {const lines=readSplitLines();lines.push({category:"Miscellaneous / Irregular",amount:0});modal.lines=lines;render();bindModalEvents();}
  if (action === "split-save") await saveSplit();
  if (action === "budget") {if(screen!=="settings"){navigateTo("settings");return;}modal="budget";render();bindModalEvents();}
  if (action === "account-add") {modal={type:"account"};render();bindModalEvents();}
  if (action === "transaction-add") {modal="transaction";render();bindModalEvents();}
  if (action === "contribution-add") {modal="contribution";render();bindModalEvents();return;}
  if (action === "opening-contribution-add") {modal="opening-contribution";render();bindModalEvents();return;}
  if (action === "card-credit-add") {modal="card-credit";render();bindModalEvents();return;}
  if (action === "receipt-scan" || action === "receipt-manual") {
    const accounts=state.accounts.filter((account)=>account.kind==="cash"||account.kind==="liability");
    const defaultAccount=accounts.find((account)=>account.owner===signedInUser&&account.kind==="cash")||accounts[0];
    receiptAttachmentDraft=null;
    receiptSubmissionId=crypto.randomUUID();
    receiptTotalTouched=false;
    receiptDraft={merchant:"",date:householdDate(),receiptTotalCents:0,accountId:defaultAccount?.id||"",items:[]};
    modal=action==="receipt-scan"?"receipt-scan":"receipt-entry";
    render();bindModalEvents();
  }
  if (action === "receipt-add-item") {receiptDraft=readReceiptDraft();receiptDraft.items.push({name:"",quantity:1,unitPriceCents:0,lineTotalCents:0,category:null,classification:null,classificationConfirmed:false});render();bindModalEvents();refreshReceiptTotals();}
  if (action === "receipt-save") await saveReceipt();
  if (action === "receipt-delete-ask") {
    event.preventDefault();
    event.stopPropagation();
    const receiptId=event.currentTarget.dataset.receiptId||modal?.id;
    if(!receiptId){showToast("Could not find this expense to remove.");return;}
    modal={type:"receipt-view",id:receiptId,confirmDelete:true};
    render();
    return;
  }
  if (action === "receipt-delete-cancel") {
    event.preventDefault();
    event.stopPropagation();
    modal={type:"receipt-view",id:modal?.id};
    render();
    return;
  }
  if (action === "receipt-delete") {
    event.preventDefault();
    event.stopPropagation();
    const receiptId=event.currentTarget.dataset.receiptId||modal?.id;
    if(!receiptId){showToast("Could not find this expense to remove.");return;}
    if(!modal?.confirmDelete){modal={type:"receipt-view",id:receiptId,confirmDelete:true};render();return;}
    const response=await fetch(`/api/receipts/${encodeURIComponent(receiptId)}`,{method:"DELETE"});
    const result=await response.json();
    if(!response.ok){showToast(result.error||"Could not remove this receipt expense.");return;}
    modal="";await loadState();showToast("Receipt expense, line items, and proof removed. Totals were recalculated.");
    return;
  }
  if (action === "receipt-match-toggle") {
    event.preventDefault();
    event.stopPropagation();
    await toggleReceiptMatched(event.currentTarget.dataset.receiptId, event.currentTarget.dataset.matched !== "true");
    return;
  }
  if (action === "import-delete") {
    event.preventDefault();
    event.stopPropagation();
    const transactionId=event.currentTarget.dataset.transactionId;
    if(!transactionId){showToast("Could not find that imported row.");return;}
    const response=await fetch(`/api/transactions/${encodeURIComponent(transactionId)}`,{method:"DELETE"});
    const result=await response.json();
    if(!response.ok){showToast(result.error||"Could not remove the imported row.");return;}
    if(result.state)state=result.state; else await loadState();
    render();
    showToast("Imported row removed. Nothing else was deleted.");
    return;
  }
  if (action === "transaction-delete" || action === "transaction-delete-confirm") {
    const transactionId = action === "transaction-delete" ? event.currentTarget.dataset.transactionId : modal?.id;
    const transaction=state.transactions.find((item)=>item.id===transactionId);
    if (!transaction) { showToast("That transaction could not be found."); return; }
    if (action === "transaction-delete") {
      if (!transaction.manual || (transaction.type !== "income" && !transaction.manualTransfer &&
          !(transaction.type === "transfer" && ["Investment contribution", "Debt repayment"].includes(transaction.category)))) {
        showToast("Only supported manually entered records can be removed here.");
        return;
      }
      modal = { type: "transaction-delete", id: transaction.id };
      render();
      return;
    }
    if (transaction.manualTransfer) {
      try {
        const response = await fetch(`/api/manual-transfers/${encodeURIComponent(transaction.id)}`, { method:"DELETE" });
        const result = await response.json();
        if (!response.ok) { showToast(result.error || "Could not remove transfer."); return; }
        state = result.state; modal = ""; render(); showToast("Transfer removed and both balances restored.");
      } catch (error) { showToast(error.message || "Could not remove transfer."); }
      return;
    }
    if (transaction.manual && transaction.type === "transfer" && transaction.category === "Debt repayment") {
      const button = event.currentTarget;
      if (button.disabled) return;
      button.disabled = true;
      try {
        const response = await fetch(`/api/manual-debt-payments/${encodeURIComponent(transaction.id)}`, { method:"DELETE" });
        const result = await response.json();
        if (!response.ok) { showToast(result.error || "Could not remove debt payment."); return; }
        state = result.state; modal = ""; render(); showToast("Debt payment removed and both balances restored.");
      } catch (error) { showToast(error.message || "Could not remove debt payment."); }
      finally { button.disabled = false; }
      return;
    }
    if(transaction?.type==="transfer"&&transaction.category==="Investment contribution"&&transaction.manual){
      const response=await fetch(`/api/transactions/${encodeURIComponent(transaction.id)}`,{method:"DELETE"});
      const result=await response.json();
      if(!response.ok){showToast(result.error||"Could not remove this investment contribution.");return;}
      state=result.state||await loadState();
      modal="";render();showToast("Investment contribution removed and both account balances reversed.");
      return;
    }
    if(!transaction||transaction.type!=="income"||!transaction.manual){showToast("Only manually entered income or investment contributions can be removed here.");return;}
    const account=state.accounts.find((item)=>item.name===transaction.account&&item.owner===transaction.owner);
    if(!account||toCents(account.balance)<amountCents(transaction,"amount")){showToast("The income's source account no longer has the full recorded deposit to reverse.");return;}
    account.balance=fromCents(toCents(account.balance)-amountCents(transaction,"amount"));
    state.transactions=state.transactions.filter((item)=>item.id!==transaction.id);
    if(await persist()){modal="";render();showToast("Income record removed and its exact balance change reversed.");}
    return;
  }
  if (action === "save-snowball") {
    const target=Number(app.querySelector("#snowballMonthlyTarget").value);
    if(!Number.isFinite(target)||target<0){showToast("Enter a non-negative monthly debt target.");return;}
    state.debtPlanMonthlyTarget=roundMoney(target);
    state.debtPlanExtraMonthly=Math.max(0,subtractMoney(target,metrics().monthlyDebtPayments));
    if(await persist()){render();showToast("Debt snowball monthly target saved.");}
  }
  if (action === "category-plan-save") {
    const weights = {};
    for (const input of app.querySelectorAll(".category-plan-weight")) {
      const percent = input.value.trim();
      if (!HouseholdMath.isNonNegativeDecimal(percent, 2) || Number(percent) > 100) { showToast("Enter category allocations from 0 to 100%, with at most two decimal places."); return; }
      weights[input.dataset.categoryId] = HouseholdMath.toBasisPoints(percent);
    }
    if (HouseholdMath.CATEGORY_PLAN_CATEGORIES.reduce((sum, id) => sum + (weights[id] || 0), 0) !== 10000) {
      showToast("Category allocations must add up to 100.00%."); return;
    }
    state.categoryPlanPercentages = weights;
    if (await persist()) { render(); showToast("Category allocations saved."); }
    return;
  }
  if (action === "budget-cover") {
    if (view !== "Combined Household") { showToast("Switch to Combined Household to move amounts within the household plan."); return; }
    const model = categoryPlanModel();
    const target = model.rows.find((row)=>row.id===event.currentTarget.dataset.categoryId);
    if (!target || target.remainingCents >= 0) { showToast("That category has no overage to cover."); return; }
    let needed = -target.remainingCents;
    const donors = model.rows.filter((row)=>row.id!==target.id&&row.remainingCents>0).sort((a,b)=>b.remainingCents-a.remainingCents);
    const available = donors.reduce((sum,row)=>sum+row.remainingCents,0);
    if (available < needed) { showToast(`There is only ${cad(fromCents(available))} remaining across other categories; the overage cannot be covered without exceeding income.`); return; }
    const movedEntries = [];
    for (const donor of donors) {
      if (!needed) break;
      const moved = Math.min(needed,donor.remainingCents);
      movedEntries.push({ row: donor, cents: moved });
      needed -= moved;
    }
    modal = { type: "budget-cover", target, donors: movedEntries, deficit: -target.remainingCents, incomeCents: model.incomeCents };
    render();
    return;
  }
  if (action === "budget-cover-confirm") {
    if (modal?.type !== "budget-cover") return;
    const plan = modal;
    state.categoryBudgetAdjustments ||= {};
    for (const moved of plan.donors) {
      state.categoryBudgetAdjustments[moved.row.id] = Number(state.categoryBudgetAdjustments[moved.row.id] || 0) - moved.cents;
      state.categoryBudgetAdjustments[plan.target.id] = Number(state.categoryBudgetAdjustments[plan.target.id] || 0) + moved.cents;
    }
    const reason = `Covered ${plan.target.id} overage using remaining category funds.`;
    if (await persist({ budgetCoverReason: reason })) { modal = ""; render(); showToast("Budget plan rebalanced with your confirmation."); }
    return;
  }
  if (action === "clear-demo") await clearDemoRecords();
  if (action === "account-close" || action === "account-remove" || action === "account-remove-confirm") {
    const accountId = action === "account-remove-confirm" ? modal?.id : event.currentTarget.dataset.accountId;
    const account = state.accounts.find((item) => item.id === accountId);
    if (!account) { showToast("That account could not be found."); return; }
    if (action === "account-close") {
      account.closed = !account.closed;
      if (await persist()) { render(); showToast(account.closed ? "Account closed and excluded from current totals." : "Account reopened."); }
      return;
    }
    if (action === "account-remove") {
      modal = { type: "account-remove", id: account.id };
      render();
      return;
    }
    try {
      const response = await fetch(`/api/accounts/${encodeURIComponent(accountId)}`, { method:"DELETE" });
      const result = await response.json();
      if (!response.ok) { showToast(result.error || "Could not remove the account."); return; }
      state = result.state; modal = ""; render(); showToast("Account removed. Linked records were kept.");
    } catch (error) {
      showToast(error.message || "Could not remove the account.");
    }
    return;
  }
  if (action === "schedule-delete") {
    if(!window.confirm("Remove this recurring item from your forecast?"))return;
    state.schedule=state.schedule.filter(item=>item.id!==event.currentTarget.dataset.scheduleId);
    if(await persist()){render();showToast("Recurring item removed.");}
  }
  if (action === "merchant-rules") {modal="rules";render();bindModalEvents();}
  if (action === "rule-save") {
    const form=event.currentTarget.closest(".merchant-rule-form");
    const merchant=form?.elements.namedItem("merchant")?.value.trim();
    const category=form?.elements.namedItem("category")?.value;
    const classification=form?.elements.namedItem("classification")?.value;
    if(!merchant){showToast("Enter a merchant name for this rule.");return;}
    const index=form.dataset.ruleIndex==="new"?-1:Number(form.dataset.ruleIndex);
    const rule={merchant,category,classification};
    if(index>=0&&state.merchantRules[index])state.merchantRules[index]=rule;
    else state.merchantRules.unshift(rule);
    if(await persist()){modal="rules";render();bindModalEvents();showToast("Merchant rule saved; future matching entries will show its suggestion.");}
  }
  if (action === "rule-delete") {
    const index=Number(event.currentTarget.closest(".merchant-rule-form")?.dataset.ruleIndex);
    if(!Number.isSafeInteger(index)||!state.merchantRules[index]){showToast("Could not find that merchant rule.");return;}
    state.merchantRules.splice(index,1);
    if(await persist()){modal="rules";render();bindModalEvents();showToast("Merchant rule deleted.");}
  }
  if (action === "classification-bulk") {
    const selected=[...app.querySelectorAll(".classification-select:checked")].map((input)=>({
      transactionId:input.dataset.transactionId,
      ...(input.dataset.itemIndex===undefined?{}:{index:Number(input.dataset.itemIndex)})
    }));
    const category=app.querySelector("#bulkCategory")?.value;
    const classification=app.querySelector("#bulkMark")?.value;
    if(!selected.length){showToast("Select one or more items from Classification review.");return;}
    if(!category&&!classification){showToast("Choose a category, a mark, or both.");return;}
    const response=await fetch("/api/classification/bulk",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
      items:selected,category:category||undefined,classification:classification||undefined,
      reason:app.querySelector("#bulkReason")?.value||"Confirmed suggestion"
    })});
    const result=await response.json();
    if(!response.ok){showToast(result.error||"Could not update classifications.");return;}
    state=result.state;render();showToast(`${result.changed} item(s) classified and recorded.`);
  }
  if (action === "stock-delete") {
    state.homeStock=(state.homeStock||[]).filter((item)=>item.id!==event.currentTarget.dataset.stockId);
    if(await persist()){render();showToast("Home stock item removed.");}
  }
  if (action === "return-task-create") {
    const card=event.currentTarget.closest(".flag-card");
    const response=await fetch("/api/return-tasks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
      transactionId:event.currentTarget.dataset.transactionId,
      ...(event.currentTarget.dataset.itemIndex===undefined?{}:{index:Number(event.currentTarget.dataset.itemIndex)}),
      returnBy:card?.querySelector(".return-by-input")?.value||null
    })});
    const result=await response.json();
    if(!response.ok){showToast(result.error||"Could not create return reminder.");return;}
    state=result.state;render();showToast("Consider return reminder added.");
  }
  if (action === "return-task-finish") {
    const taskId=event.currentTarget.dataset.taskId;
    const status=event.currentTarget.dataset.status;
    const card=event.currentTarget.closest(".flag-card");
    const response=await fetch(`/api/return-tasks/${encodeURIComponent(taskId)}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({
      status,
      reason:card?.querySelector(".kept-reason")?.value||""
    })});
    const result=await response.json();
    if(!response.ok){showToast(result.error||"Could not finish the return task.");return;}
    state=result.state;render();showToast(status==="Returned"?"Refund recorded and linked to the expense.":`Task marked ${status.toLowerCase()}.`);
  }
  if (action === "return-task-edit" || action === "return-task-delete") {
    const taskId = event.currentTarget.dataset.taskId;
    const card = event.currentTarget.closest(".flag-card");
    if (action === "return-task-delete" && !window.confirm("Delete this reminder? Any recorded refund will remain in the ledger.")) return;
    const response = await fetch(`/api/return-tasks/${encodeURIComponent(taskId)}`, action === "return-task-delete"
      ? { method:"DELETE" }
      : { method:"PATCH", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ returnBy:card.querySelector(".task-return-by").value || null }) });
    const result = await response.json();
    if (!response.ok) { showToast(result.error || "Could not update return task."); return; }
    state = result.state; render(); showToast("Return task updated."); return;
  }
  if (action === "tax-export") exportTaxCsv();
  if (action === "tax-add") {modal="receipt";render();bindModalEvents();}
  if (action === "balance-update") {modal="balance";render();bindModalEvents();}
  if (action === "debt-tip") {modal="debt-help";render();bindModalEvents();}
  if (action === "plaid-connect") await checkPlaid();
  if (action === "plaid-sync") await syncPlaid();
  if (action === "toggle-muted") {
    const joint = state.accounts.find((account)=>account.owner==="Joint"&&account.kind==="cash");
    if(joint){const previous=joint.muted;joint.muted=!joint.muted;if(!await persist()){joint.muted=previous;return;}showToast(joint.muted?"Joint account feed marked muted.":"Joint account feed re-enabled.");render();}
  }
}
function readSplitLines() {
  const categories=[...app.querySelectorAll(".split-category")].map((input)=>input.value);
  const amounts=[...app.querySelectorAll(".split-amount")].map((input)=>roundMoney(input.value));
  return categories.map((category,index)=>({category,amount:amounts[index]}));
}
function proposalFieldsMarkup(kind) {
  const items = allClassificationItems().filter((item) => item.transactionId && state.transactions.some((entry) => entry.id === item.transactionId));
  if (kind === "classification" || kind === "category") {
    const options = items.map((item) => `<option value="${esc(JSON.stringify({transactionId:item.transactionId,index:item.index}))}">${esc(item.merchant)} · ${esc(item.name)} · ${esc(item.date)}</option>`).join("");
    const values = kind === "classification" ? ["Essentials", "Wants"] : classifyCategories;
    return `<label>Expense item <select class="select" name="target" required><option value="">Choose an expense item</option>${options}</select></label><label>New ${kind === "classification" ? "mark" : "category"} <select class="select" name="value">${values.map((item) => `<option value="${esc(item)}">${esc(item === "Essentials" ? "Needs" : categoryLabel(item))}</option>`).join("")}</select></label>`;
  }
  if (kind === "receipt-match") return `<label>Receipt <select class="select" name="receiptId" required><option value="">Choose a receipt</option>${(state.groceryReceipts || []).map((receipt) => `<option value="${esc(receipt.id)}">${esc(receipt.merchant)} · ${esc(receipt.date)} · ${cad(fromCents(Number(receipt.receiptTotalCents || 0)))}</option>`).join("")}</select></label>`;
  if (kind === "bill") return `<label>Bill name <input class="input" name="billName" maxlength="100" required></label><label>Amount (CAD) <input class="input" name="billAmount" type="number" step=".01" min=".01" required></label><label>First due date <input class="input" name="billDate" type="date" value="${householdDate()}" required></label><label>Owner <select class="select" name="billOwner">${["Joint","Partner A","Partner B"].map((item) => `<option value="${item}">${esc(displayName(item))}</option>`).join("")}</select></label><label>Paid from <select class="select" name="billAccount" required><option value="">Choose an account</option>${state.accounts.filter((account) => ["cash", "liability"].includes(account.kind) && !account.closed).map((account) => `<option value="${esc(account.id)}">${esc(account.name)} · ${esc(displayName(account.owner))}</option>`).join("")}</select></label><label>Payment <select class="select" name="billMethod"><option value="manual">Paid by hand</option><option value="automatic">Automatic withdrawal</option></select></label><label>Type <select class="select" name="billFixed"><option>Fixed</option><option>Variable</option></select></label>`;
  const transactions = state.transactions.filter((item) => item.type === "expense" && item.status === "Actual");
  return `<label>Expense <select class="select" name="transactionId" required><option value="">Choose an expense</option>${transactions.map((item) => `<option value="${esc(item.id)}">${esc(item.merchant)} · ${esc(item.date)} · ${cad(item.amount)}</option>`).join("")}</select></label><label>Correct ${kind === "expense-date" ? "date" : "amount (CAD)"} <input class="input" name="value" type="${kind === "expense-date" ? "date" : "number"}" ${kind === "expense-amount" ? `min=".01" step=".01"` : ""} required></label><div id="proposalLineAmounts"></div>`;
}
function updateProposalLines(form) {
  const wrapper = form.querySelector("#proposalLineAmounts");
  if (!wrapper || form.elements.namedItem("kind").value !== "expense-amount") return;
  const transaction = state.transactions.find((item) => item.id === form.elements.namedItem("transactionId").value);
  const receipt = receiptForTransaction(transaction);
  const lines = receipt?.items || transaction?.splits || [];
  wrapper.innerHTML = lines.length ? `<p>Correct each line amount too. The lines must add up to the corrected total.</p>${lines.map((item, index) => {
    const cents = receipt ? receiptItemCents(item) : amountCents(item, "amount");
    return `<label>${esc(item.name || item.category || `Line ${index + 1}`)}${item.quantity > 1 ? ` · quantity ${item.quantity}` : ""} <input class="input proposal-line-amount" type="number" step=".01" ${item.kind === "discount" ? `max="-.01"` : `min="0"`} required value="${fromCents(cents).toFixed(2)}"></label>`;
  }).join("")}` : "";
}
function bindModalEvents() {
  const modalRoot = app.querySelector(".modal-backdrop");
  if (!modalRoot || modalRoot.dataset.bound === "1") return;
  modalRoot.dataset.bound = "1";
  if (modal?.type === "receipt-view") {
    const receipt = (state.groceryReceipts || []).find((item) => item.id === modal.id);
    const transaction = receipt && state.transactions.find((item) => item.id === receipt.expenseTransactionId || item.receiptId === receipt.id);
    if (transaction) modalRoot.querySelectorAll(".receipt-item-list li").forEach((row, index) => {
      const item = receipt.items[index];
      if (item?.classification === "Wants" && transaction.splits?.[index]) {
        row.insertAdjacentHTML("beforeend", wantOwnerSelect(transaction, item, index));
      }
    });
  }
  if (modal?.type === "split") {
    const transaction = state.transactions.find((item) => item.id === modal.splitId);
    const receipt = transaction && receiptForTransaction(transaction);
    if (transaction && receipt?.items?.length) modalRoot.querySelectorAll(".item-split-line").forEach((row, index) => {
      const item = receipt.items[index];
      row.insertAdjacentHTML("beforeend", `<label class="want-owner-choice split-want-choice">Whose want? <select class="select split-want-owner">${wantOwnerOptions(HouseholdMath.wantsOwner(state,transaction,item))}</select></label>`);
      const choice = row.querySelector(".split-want-choice");
      const select = choice.querySelector("select");
      if (item.wantOwner) select.dataset.explicit = "true";
      select.addEventListener("change", () => { select.dataset.explicit = "true"; });
      const update = () => { choice.hidden = row.querySelector(".split-item-classification").value !== "Wants"; };
      row.querySelector(".split-item-classification").addEventListener("change", update);
      update();
    });
  }
  bindSavedWantOwners(modalRoot);
  const proposalForm = app.querySelector("#proposalForm");
  if (proposalForm) {
    const updateFields = () => {
      proposalForm.querySelector("#proposalFields").innerHTML = proposalFieldsMarkup(proposalForm.elements.namedItem("kind").value);
      proposalForm.elements.namedItem("transactionId")?.addEventListener("change", () => updateProposalLines(proposalForm));
      updateProposalLines(proposalForm);
    };
    proposalForm.elements.namedItem("kind").addEventListener("change", updateFields);
    updateFields();
    proposalForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = new FormData(proposalForm);
      const kind = String(data.get("kind"));
      let change = { kind };
      if (kind === "classification" || kind === "category") change = { ...change, ...JSON.parse(String(data.get("target"))), value:data.get("value") };
      else if (kind === "receipt-match") change.receiptId = data.get("receiptId");
      else if (kind === "bill") change.bill = { name:data.get("billName"), amount:data.get("billAmount"), date:data.get("billDate"), owner:data.get("billOwner"), paidFromAccountId:data.get("billAccount"), paymentMethod:data.get("billMethod"), fixedVariable:data.get("billFixed") };
      else {
        change.transactionId = data.get("transactionId"); change.value = data.get("value");
        const lines = [...proposalForm.querySelectorAll(".proposal-line-amount")];
        if (lines.length) change.lineAmounts = lines.map((input) => input.value);
      }
      const button = proposalForm.querySelector("button[type='submit'], button.primary");
      button.disabled = true;
      try {
        const response = await fetch("/api/accountant-workflows/proposals", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ description:data.get("description"), change }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not post the proposal.");
        state = result.state; modal = ""; render(); showToast("Proposal posted. No change has been applied.");
      } catch (error) { showToast(error.message || "Could not post the proposal."); }
      finally { button.disabled = false; }
    });
  }
  if (signedInUser === "Accountant") {
    if (modal === "transaction") addAccountantOwnerChoice(app.querySelector("#transactionForm"), ["select[name='accountId']", "select[name='debtAccountId']"]);
    if (modal?.type === "manual-transfer" && !modal.id) addAccountantOwnerChoice(app.querySelector("#manualTransferForm"), ["select[name='sourceAccountId']"]);
    if (modal === "receipt-entry" || modal === "receipt-scan") addAccountantOwnerChoice(app.querySelector("#receiptForm"), ["#receiptAccount"], receiptDraft?.owner);
    if (modal === "contribution") addAccountantOwnerChoice(app.querySelector("#investmentContributionForm"), ["select[name='investmentAccountId']", "select[name='cashAccountId']"]);
    if (modal === "opening-contribution") addAccountantOwnerChoice(app.querySelector("#openingInvestmentContributionForm"), ["select[name='investmentAccountId']"]);
    if (modal === "card-credit") addAccountantOwnerChoice(app.querySelector("#cardCreditForm"), ["select[name='debtAccountId']"]);
  }
  const scheduleForm=app.querySelector("#scheduleForm");
  if(scheduleForm){
    const typeSelect=scheduleForm.elements.namedItem("type");
    if(modal?.typeValue)typeSelect.value=modal.typeValue;
    const savedBill=state.schedule.find((item)=>item.id===modal?.id);
    const payingAccounts=state.accounts.filter((account)=>["cash","liability"].includes(account.kind)&&(!account.closed||account.id===savedBill?.paidFromAccountId));
    const billFields=document.createElement("div");
    billFields.className="schedule-bill-fields";
    billFields.innerHTML=`<div class="grid two-col"><div class="form-row"><label>Due day of month (optional)</label><input class="input" type="number" min="1" max="31" name="dueDay" value="${esc(state.schedule.find((item)=>item.id===modal?.id)?.dueDay??"")}"></div><div class="form-row"><label>Fixed or variable</label><select class="select" name="fixedVariable"><option value="">Not marked</option><option value="Fixed">Fixed</option><option value="Variable">Variable</option></select></div></div><div class="grid two-col"><div class="form-row"><label>Payment method</label><select class="select" name="paymentMethod"><option value="">Not set</option><option value="automatic">Automatic withdrawal</option><option value="manual">Paid by hand</option></select></div><div class="form-row"><label>Paying account</label><select class="select" name="paidFromAccountId"><option value="">Not set</option>${payingAccounts.map((account)=>`<option value="${esc(account.id)}">${esc(account.name)} · ${esc(displayName(account.owner))}${account.closed?" · Closed":""}</option>`).join("")}</select></div></div>`;
    if(savedBill?.paidFromAccountId&&!payingAccounts.some((account)=>account.id===savedBill.paidFromAccountId)){
      billFields.querySelector("[name='paidFromAccountId']").insertAdjacentHTML("beforeend",`<option value="${esc(savedBill.paidFromAccountId)}">Previously selected account unavailable</option>`);
    }
    const notice=scheduleForm.querySelector(".notice");
    if(notice)notice.before(billFields);else scheduleForm.append(billFields);
    billFields.querySelector("[name='fixedVariable']").value=savedBill?.fixedVariable||"";
    billFields.querySelector("[name='paymentMethod']").value=savedBill?.paymentMethod||"";
    billFields.querySelector("[name='paidFromAccountId']").value=savedBill?.paidFromAccountId||"";
    const updateBillFields=()=>{billFields.hidden=typeSelect.value!=="bill";};
    typeSelect.addEventListener("change",updateBillFields);
    updateBillFields();
  }
  app.querySelector("#profileNamesForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type='submit']");
    button.disabled = true;
    try {
      const data = new FormData(form);
      const response = await fetch("/api/profile-names", { method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ partnerA:data.get("partnerA"), partnerB:data.get("partnerB"), household:data.get("household") }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save names.");
      profileNames = result.names;
      state.profileNames = result.names;
      state.household = result.household;
      modal = ""; render(); showToast("Display names saved.");
    } catch (error) {
      form.querySelector("#profileNamesError").textContent = error.message || "Could not save names.";
    } finally { button.disabled = false; }
  });
  app.querySelector("#workspacePasscodeForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type='submit']");
    button.disabled = true;
    try {
      const data = new FormData(form);
      const response = await fetch("/api/workspace/passcode", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ currentPasscode:data.get("currentPasscode"), newPasscode:data.get("newPasscode") }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not change the workspace passcode.");
      modal = ""; render(); showToast("Workspace passcode changed.");
    } catch (error) {
      form.querySelector("#workspacePasscodeError").textContent = error.message || "Could not change the workspace passcode.";
    } finally { button.disabled = false; }
  });
  app.querySelector("#restoreForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type='submit']");
    button.disabled = true;
    let restored = false;
    try {
      await restoreRequest("confirm", { id: modal.id, version: modal.version, hash: modal.hash, passcode: new FormData(form).get("passcode") });
      restored = true;
      modal = "";
      history.pushState(null, "", "/overview");
      readPageRoute();
      await loadState();
      showToast("Backup restored. Your current passcodes were kept.");
    } catch (error) {
      if (restored) {
        showToast("The backup was restored, but the page could not refresh. Reload to see the restored book.");
      } else {
        form.querySelector("#restoreError").textContent = error.message || "Could not restore the backup. Nothing was changed.";
      }
    } finally { button.disabled = false; }
  });
  app.querySelector("#startFreshForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type='submit']");
    button.disabled = true;
    try {
      const passcode = new FormData(form).get("passcode");
      const response = await fetch("/api/start-fresh", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ passcode }) });
      const result = await response.json();
      if (!response.ok) { form.querySelector("#startFreshError").textContent = result.error || "Could not clear household data."; return; }
      state = result.state; modal = ""; render(); showToast("Your household workspace is now empty.");
    } catch (error) {
      form.querySelector("#startFreshError").textContent = error.message || "Could not clear household data.";
    } finally {
      button.disabled = false;
    }
  });
  app.querySelectorAll(".modal-backdrop[data-action], .modal [data-action]").forEach((button)=>button.addEventListener("click",handleAction));
  app.querySelectorAll(".modal [data-modal]").forEach((button)=>button.addEventListener("click",()=>{modal=button.dataset.modal;render();bindModalEvents();}));
  const accountType=app.querySelector("#accountForm select[name='accountType']");
  const accountForm=app.querySelector("#accountForm");
  if (accountType && accountForm) {
    const account=state.accounts.find((item)=>item.id===modal?.id);
    const debtTypes=["Credit card","Line of credit","Car loan","Student loan","Mortgage","Personal loan"];
    const originalType=account?.accountType||account?.bucket||(account?.kind==="liability"?"":null);
    if(account&&originalType!==null&&![...accountType.options].some((option)=>option.value===originalType)){
      const option=document.createElement("option");
      option.value=originalType;
      option.textContent=originalType||"Debt (type not set)";
      accountType.append(option);
      accountType.value=originalType;
    }
    const linkedCash=state.accounts.filter((account)=>account.kind==="cash"&&!account.closed);
    const debtFields=document.createElement("div");
    debtFields.className="debt-reminder-fields";
    debtFields.innerHTML=`<div class="grid two-col"><div class="form-row"><label>Due day of month (optional)</label><input class="input" name="dueDay" type="number" min="1" max="31" value="${esc(account?.dueDay??"")}"></div><div class="form-row"><label>Payment method</label><select class="select" name="paymentMethod"><option value="">Not set</option><option value="automatic">Automatic withdrawal</option><option value="manual">Paid by hand</option></select></div></div><div class="grid two-col"><div class="form-row"><label>Paying account</label><select class="select" name="paidFromAccountId"><option value="">Not set</option>${linkedCash.map((account)=>`<option value="${esc(account.id)}">${esc(account.name)} · ${esc(displayName(account.owner))}</option>`).join("")}</select></div><div class="form-row"><label>Hard payoff deadline (optional)</label><input class="input" name="deadlineDate" type="date"></div></div><div class="card-statement-fields"><div class="grid two-col"><div class="form-row"><label>Statement balance (optional)</label><input class="input" name="statementBalance" type="number" min="0" step="0.01" value="${esc(account?.statementBalance??"")}"></div><div class="form-row"><label>Interest billed (optional)</label><input class="input" name="statementInterest" type="number" min="0" step="0.01" value="${esc(account?.statementInterest??"")}"></div></div><div class="form-row"><label>Fees billed (optional)</label><input class="input" name="statementFees" type="number" min="0" step="0.01" value="${esc(account?.statementFees??"")}"></div><small class="muted">If blank, estimates use the current balance, interest at the APR, and no known fees. Check the statement for the actual minimum.</small></div><div class="form-row no-minimum-field"><label><input type="checkbox" name="noMinimumPayment" ${account?.noMinimumPayment===true?"checked":""}> No minimum payment (personal debts or no-pay plans)</label></div>`;
    const notice=accountForm.querySelector(".notice");
    if(notice)notice.before(debtFields);else accountForm.append(debtFields);
    debtFields.querySelector("[name='paymentMethod']").value=account?.paymentMethod||"";
    debtFields.querySelector("[name='paidFromAccountId']").value=account?.paidFromAccountId||"";
    debtFields.querySelector("[name='deadlineDate']").value=account?.deadlineDate||"";
    const noMinimumField=debtFields.querySelector(".no-minimum-field");
    const noMinimumInput=debtFields.querySelector("[name='noMinimumPayment']");
    const minimumInput=accountForm.querySelector("#minimumPaymentInput");
    minimumInput.parentElement.after(noMinimumField);
    const statementFields=debtFields.querySelector(".card-statement-fields");
    if(account&&accountType.value==="Credit card"&&Number(minimumInput.value)===0)minimumInput.value="";
    const updateDebtVisibility=()=>{
      const isDebt=debtTypes.includes(accountType.value)||(account?.kind==="liability"&&accountType.value===originalType);
      debtFields.hidden=!isDebt;
      const creditCard=accountType.value==="Credit card"&&!isRetailFinancing({name:accountForm.elements.namedItem("name").value,institution:accountForm.elements.namedItem("institution").value});
      noMinimumField.hidden=!isDebt;
      statementFields.hidden=!creditCard;
      minimumInput.disabled=isDebt&&noMinimumInput.checked;
      const draft={
        name:accountForm.elements.namedItem("name").value,
        institution:accountForm.elements.namedItem("institution").value,
        accountType:accountType.value,
        balance:Number(accountForm.elements.namedItem("balance").value),
        apr:accountForm.elements.namedItem("apr").value||"0",
        ...Object.fromEntries(["statementBalance","statementInterest","statementFees"].map((key)=>{
          const value=accountForm.elements.namedItem(key).value;
          return [key,value===""?undefined:Number(value)];
        }))
      };
      const estimate=minimumPaymentInfo(draft);
      app.querySelector("#minimumRequiredHint").textContent=estimate.estimated?`(if blank: ≈ ${cad(fromCents(estimate.amountCents))} estimated)`:"";
    };
    noMinimumInput.addEventListener("change",updateDebtVisibility);
    accountType.addEventListener("change",updateDebtVisibility);
    for(const name of ["name","institution","balance","apr","statementBalance","statementInterest","statementFees"]){
      accountForm.elements.namedItem(name).addEventListener("input",updateDebtVisibility);
    }
    updateDebtVisibility();
  }
  if (accountType && modal?.accountType && !modal.id) {
    const roomInput = app.querySelector("#accountForm input[name='contributionRoom']");
    roomInput.value = fromCents(Number(state.investmentRooms?.[modal.accountType] || 0)).toFixed(2);
  }
  app.querySelector("#accountantPasscodeForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const passcode = new FormData(event.currentTarget).get("passcode");
    const response = await fetch("/api/accountant/passcode", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ passcode }) });
    const result = await response.json();
    if (!response.ok) { showToast(result.error || "Could not set passcode."); return; }
    modal = ""; render(); showToast("Accountant passcode set.");
  });
  app.querySelector("#accountantMessageForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const id = modal.id;
    const response = await fetch(id ? `/api/accountant-messages/${encodeURIComponent(id)}` : "/api/accountant-messages", {
      method:id ? "PATCH" : "POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ title:data.get("title"), body:data.get("body"), kind:data.get("kind"), transactionId:data.get("transactionId") })
    });
    const result = await response.json();
    if (!response.ok) { showToast(result.error || "Could not save message."); return; }
    state = result.state; modal = ""; render(); showToast("Message saved.");
  });
  const manualTransactionForm=app.querySelector("#transactionForm");
  const editingTransaction = modal?.type === "transaction" ? state.transactions.find((item) => item.id === modal.id) : null;
  if (manualTransactionForm && editingTransaction?.manual && editingTransaction.type === "transfer" && editingTransaction.category === "Debt repayment") {
    const type = manualTransactionForm.elements.namedItem("type");
    [...type.options].filter((option) => option.value !== "debt").forEach((option) => option.remove());
    if (editingTransaction.sourceAccountId) manualTransactionForm.elements.namedItem("accountId").value = editingTransaction.sourceAccountId;
  }
  if (manualTransactionForm && !modal?.id) {
    manualTransactionForm.elements.namedItem("type").insertAdjacentHTML("beforeend", `<option value="manual-transfer">Transfer</option>`);
  }
  if(manualTransactionForm && [...manualTransactionForm.elements.namedItem("type").options].some((option)=>option.value==="expense")){
    const markRow=document.createElement("div");
    markRow.className="form-row";
    markRow.innerHTML=`<label>Need or want (expense classification)</label><select class="select" name="classification"><option>Essentials</option><option>Wants</option></select><small class="classification-suggestion"></small>`;
    const categorySelect=manualTransactionForm.elements.namedItem("category");
    const markSelect=markRow.querySelector("select");
    const hasExisting=modal?.type==="transaction"&&state.transactions.some((item)=>item.id===modal.id);
    const wantChoice=document.createElement("label");
    wantChoice.className="want-owner-choice";
    wantChoice.innerHTML=`Whose want? <select class="select" name="wantOwner">${wantOwnerOptions(editingTransaction ? HouseholdMath.wantsOwner(state,editingTransaction) : "Joint")}</select>`;
    markRow.append(wantChoice);
    const wantSelect=wantChoice.querySelector("select");
    if(editingTransaction?.wantOwner)wantSelect.dataset.explicit="true";
    const updateWantChoice=()=>{
      wantChoice.hidden=markSelect.value!=="Wants"||manualTransactionForm.elements.namedItem("type").value!=="expense"||Boolean(editingTransaction?.splits?.length);
      if(wantSelect.dataset.explicit!=="true"){
        const account=state.accounts.find((item)=>item.id===manualTransactionForm.elements.namedItem("accountId").value);
        if(account)wantSelect.value=account.owner;
      }
    };
    wantSelect.addEventListener("change",()=>{wantSelect.dataset.explicit="true";});
    manualTransactionForm.elements.namedItem("accountId").addEventListener("change",updateWantChoice);
    manualTransactionForm.elements.namedItem("type").addEventListener("change",updateWantChoice);
    let categoryExplicit=false;
    let markExplicit=false;
    const updateSuggestion=()=>{
      const suggestion=suggestMark(manualTransactionForm.elements.namedItem("merchant").value,"",categorySelect.value);
      markRow.querySelector("small").textContent=`Suggestion: ${suggestion.classification||"Unclassified"} · ${suggestion.source} · ${suggestion.confidence}; confirm before saving`;
      if(!hasExisting && suggestion.source==="answer rule" && !categoryExplicit)categorySelect.value=suggestion.category;
      if(suggestion.classification&&!hasExisting&&!markExplicit)markSelect.value=suggestion.classification;
      updateWantChoice();
    };
    markSelect.value=modal?.type==="transaction"?state.transactions.find((item)=>item.id===modal.id)?.classification||"Wants":"Wants";
    categorySelect.parentElement.parentElement.insertAdjacentElement("afterend",markRow);
    manualTransactionForm.elements.namedItem("merchant").addEventListener("input",updateSuggestion);
    categorySelect.addEventListener("change",()=>{categoryExplicit=true;updateSuggestion();});
    markSelect.addEventListener("change",()=>{markExplicit=true;updateWantChoice();});
    updateSuggestion();
  }
  const splitAmounts=app.querySelectorAll(".split-amount");
  splitAmounts.forEach((input)=>input.addEventListener("input",()=>{
    const total=sumMoney([...app.querySelectorAll(".split-amount")].map((item)=>item.value));
    const tx=state.transactions.find((t)=>t.id===modal.splitId);
    app.querySelector("#splitTotal").textContent=`Split total: ${cad(total,2)} · Transaction total: ${cad(tx.amount,2)}`;
  }));
  app.querySelector("#scheduleForm")?.addEventListener("submit",async(event)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    const id=String(data.get("id")||`schedule-${Date.now()}`);
    const existing=state.schedule.find((entry)=>entry.id===id);
    const type=String(data.get("type"));
    const dueDayRaw=String(data.get("dueDay")||"").trim();
    const dueDay=dueDayRaw?Number(dueDayRaw):undefined;
    const paidFromAccountId=String(data.get("paidFromAccountId")||"")||undefined;
    if(dueDay!==undefined&&(!Number.isInteger(dueDay)||dueDay<1||dueDay>31)){showToast("Due day must be between 1 and 31.");return;}
    if(paidFromAccountId&&paidFromAccountId!==existing?.paidFromAccountId&&!state.accounts.some((account)=>account.id===paidFromAccountId&&["cash","liability"].includes(account.kind)&&!account.closed)){showToast("Choose an open cash or debt account for the bill.");return;}
    const item={...(existing||{}),id,name:String(data.get("name")).trim(),type,amount:Number(data.get("amount")),date:String(data.get("date")),cadence:String(data.get("cadence")),owner:String(data.get("owner")),status:existing?.status||"Expected",active:existing?.active!==false,
      ...(type==="bill"?{dueDay,fixedVariable:String(data.get("fixedVariable")||"")||undefined,paymentMethod:String(data.get("paymentMethod")||"")||undefined,paidFromAccountId}: {})};
    if(existing)state.schedule[state.schedule.indexOf(existing)]=item;else state.schedule.push(item);
    if(!await persist())return;modal="";render();showToast(type==="bill"?"Repeating bill saved.":"Recurring income saved.");
  });
  const goalForm=app.querySelector("#goalForm");
  goalForm?.elements.namedItem("emergency")?.addEventListener("change",(event)=>{
    const targetInput=goalForm.elements.namedItem("targetAmount");
    const suggestion=emergencyFundSuggested();
    if(event.currentTarget.checked&&!String(targetInput.value||"").trim()&&suggestion.target!==null)targetInput.value=suggestion.target.toFixed(2);
  });
  goalForm?.addEventListener("submit",async(event)=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const targetAmount=Number(data.get("targetAmount"));
    if(!Number.isFinite(targetAmount)||targetAmount<=0){showToast("Enter a positive goal target amount.");return;}
    const id=String(data.get("id")||`goal-${Date.now()}`);
    const existing=(state.goals||[]).find((goal)=>goal.id===id);
    const targetDate=String(data.get("targetDate")||"")||undefined;
    const linkedAccountIds=[...goalForm.querySelectorAll("input[name='linkedAccountIds']:checked")].map((input)=>input.value);
    const goal={...(existing||{}),id,name:String(data.get("name")).trim(),targetAmount:roundMoney(targetAmount),targetDate,
      owner:String(data.get("owner")),share:String(data.get("share")),linkedAccountIds,emergency:data.get("emergency")==="on",
      status:existing?.status||"active",updatedAt:new Date().toISOString()};
    state.goals||=[];
    if(existing)state.goals[state.goals.indexOf(existing)]=goal;else state.goals.unshift(goal);
    if(!await persist())return;
    modal="";render();showToast("Savings goal saved. No money was moved.");
  });
  app.querySelector("#budgetForm")?.addEventListener("submit",async (event)=>{
    event.preventDefault();
    const values=[...app.querySelectorAll(".budget-input")].map((input)=>HouseholdMath.fixedDecimal(input.value,2));
    if(values.reduce((sum,value)=>sum+toCents(value),0)!==10000){showToast("Budget targets must add up to exactly 100%.");return;}
    try {
      const response = await fetch("/api/budget-shares", { method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ targets:values }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save budget shares.");
      state.budget = result.budget;
      modal="";render();showToast("Household budget targets updated.");
    } catch (error) { showToast(error.message || "Could not save budget shares."); }
  });
  app.querySelectorAll(".budget-input").forEach((input)=>input.addEventListener("input",()=>{
    const total=[...app.querySelectorAll(".budget-input")].reduce((sum,item)=>sum+toCents(item.value),0);
    app.querySelector("#budgetTotal").textContent=`Total: ${fromCents(total)}%${total===10000?" ✓":" · targets must add up to 100%"}`;
  }));
  app.querySelector("#taxReceiptForm")?.addEventListener("submit",(event)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    state.taxDeductions.unshift({id:`tax-${Date.now()}`,merchant:data.get("merchant"),category:data.get("category"),amount:roundMoney(data.get("amount")),date:data.get("date"),owner:data.get("owner"),tag:data.get("tag")||"Receipt"});
    persist().then((saved)=>{if(!saved)return;modal="";render();showToast("Receipt added to your tax vault.");});
  });
  app.querySelector("#balanceForm")?.addEventListener("submit",(event)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);const account=state.accounts.find((item)=>item.id===data.get("id"));
    account.balance=Number(data.get("balance"));account.acb=Number(data.get("acb"));persist().then((saved)=>{if(!saved)return;modal="";render();showToast(`${account.name} updated.`);});
  });
  app.querySelector("#accountForm")?.addEventListener("submit",saveAccount);
  app.querySelector("#investmentContributionForm")?.addEventListener("submit",saveInvestmentContribution);
  app.querySelector("#openingInvestmentContributionForm")?.addEventListener("submit",saveOpeningInvestmentContribution);
  app.querySelector("#cardCreditForm")?.addEventListener("submit",saveCardCredit);
  manualTransactionForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (manualTransactionSaveInProgress) return;
    const button = manualTransactionForm.querySelector(".modal-actions .button.primary");
    manualTransactionSaveInProgress = true;
    button.disabled = true;
    try { await saveManualTransaction(event); }
    catch (error) { showToast(`Could not complete the entry: ${error.message || "unexpected error"}. Refresh before retrying.`); }
    finally { manualTransactionSaveInProgress = false; button.disabled = false; }
  });
  const updateTransactionAccountLabel = () => {
    if (!manualTransactionForm) return;
    const type = manualTransactionForm.elements.namedItem("type").value;
    app.querySelector("#transactionAccountLabel").textContent =
      type === "income" ? "Account receiving the income" : type === "debt" ? "Cash account paying the debt" : "Account";
    app.querySelector("#incomeSplitWrap").hidden = type !== "income";
    const splitMode = manualTransactionForm.elements.namedItem("incomeSplitMode");
    app.querySelector("#customIncomeSplitWrap").hidden = splitMode?.value !== "custom";
  };
  updateTransactionAccountLabel();
  app.querySelector("#transactionForm select[name='incomeSplitMode']")?.addEventListener("change", (event) => {
    app.querySelector("#customIncomeSplitWrap").hidden = event.currentTarget.value !== "custom";
  });
  app.querySelector("#transactionForm select[name='type']")?.addEventListener("change",event=>{
    const categorySelect = app.querySelector("#transactionForm select[name='category']");
    const categories = event.target.value === "expense" ? classifyCategories : ["Salary", "Debt repayment"];
    categorySelect.innerHTML = categories.map((category) => `<option value="${esc(category)}">${esc(category)}</option>`).join("");
    if (event.target.value === "manual-transfer") { modal={type:"manual-transfer"}; render(); return; }
    const debtPayment=event.target.value==="debt";
    app.querySelector("#debtTargetWrap").hidden=!debtPayment;
    if(debtPayment)app.querySelector("#transactionForm select[name='category']").value="Debt repayment";
    else if(event.target.value==="income")app.querySelector("#transactionForm select[name='category']").value="Salary";
    updateTransactionAccountLabel();
  });
  app.querySelector("#manualTransferForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type='submit']");
    if (button.disabled) return;
    const data = new FormData(form);
    if (data.get("sourceAccountId") === data.get("targetAccountId")) { showToast("Choose two different accounts."); return; }
    if (!accountantOwnerMatches(form, [data.get("sourceAccountId")])) return;
    button.disabled = true;
    try {
      const id = modal.id;
      const response = await fetch(id ? `/api/manual-transfers/${encodeURIComponent(id)}` : "/api/manual-transfers", {
        method:id ? "PUT" : "POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ date:data.get("date"), amount:data.get("amount"), sourceAccountId:data.get("sourceAccountId"), targetAccountId:data.get("targetAccountId"), note:data.get("note") })
      });
      const result = await response.json();
      if (!response.ok) { showToast(result.error || "Could not save transfer."); return; }
      state = result.state; modal = ""; render(); showToast("Transfer saved.");
    } catch (error) { showToast(error.message || "Could not save transfer."); }
    finally { button.disabled = false; }
  });
  app.querySelector("#receiptImage")?.addEventListener("change",scanReceiptImage);
  app.querySelector("#receiptSearch")?.addEventListener("input",(event)=>{receiptSearch=event.target.value;});
  app.querySelector("#receiptForm")?.addEventListener("submit",async(event)=>{
    event.preventDefault();
    if (receiptSaveInProgress) return;
    const button = event.currentTarget.querySelector("button[type='submit']");
    receiptSaveInProgress = true;
    button.disabled = true;
    try { await saveReceipt(); }
    finally { receiptSaveInProgress = false; button.disabled = false; }
  });
  const receiptForm = app.querySelector("#receiptForm");
  if (receiptForm) {
    const warning = document.createElement("div");
    warning.id = "receiptOverrideWarning";
    warning.className = "notice receipt-mismatch";
    warning.hidden = true;
    warning.innerHTML = `<p></p><label><input type="checkbox" id="receiptOverrideConfirmed"> Save these marks anyway</label>`;
    app.querySelector("#receiptValidation").insertAdjacentElement("afterend", warning);
    app.querySelectorAll(".receipt-item-row").forEach((row, index) => {
      const kind = document.createElement("select");
      kind.className = "select receipt-item-kind";
      kind.setAttribute("aria-label", "Line kind");
      kind.innerHTML = `<option value="item">Item</option><option value="discount">Savings / discount</option>`;
      kind.value = receiptDraft?.items?.[index]?.kind || "item";
      const price = row.querySelector(".receipt-item-price");
      if (kind.value === "discount") price.removeAttribute("min");
      row.prepend(kind);
      const savedItem = receiptDraft?.items?.[index];
      const currentAccount = state.accounts.find((account) => account.id === app.querySelector("#receiptAccount").value);
      row.insertAdjacentHTML("beforeend", `<label class="want-owner-choice receipt-want-choice">Whose want? <select class="select receipt-want-owner">${wantOwnerOptions(savedItem?.wantOwner || currentAccount?.owner || "Joint")}</select></label>`);
      if (savedItem?.wantOwnerExplicit) row.querySelector(".receipt-want-owner").dataset.explicit = "true";
      row.querySelector(".receipt-want-owner").addEventListener("change", (event) => { event.currentTarget.dataset.explicit = "true"; });
      kind.addEventListener("change", () => {
        if (kind.value === "discount") {
          price.removeAttribute("min");
          row.querySelector(".receipt-item-category").value = "Miscellaneous / Irregular";
          row.querySelector(".receipt-item-classification").value = "Essentials";
          row.querySelector(".classification-suggestion").textContent = "Savings / discount reduces the receipt total.";
        } else {
          price.min = "0";
        }
        refreshReceiptTotals();
        refreshReceiptOverrideWarning();
      });
      if (receiptDraft?.items?.[index]?.classificationExplicit) row.dataset.classificationExplicit = "true";
      if (receiptDraft?.items?.[index]?.categoryExplicit) row.dataset.categoryExplicit = "true";
      const suggestion = suggestMark(app.querySelector("#receiptMerchant").value, row.querySelector(".receipt-item-name").value, row.querySelector(".receipt-item-category").value);
      if (kind.value !== "discount" && suggestion.source === "answer rule") {
        if (row.dataset.categoryExplicit !== "true") row.querySelector(".receipt-item-category").value = suggestion.category;
        if (row.dataset.classificationExplicit !== "true") row.querySelector(".receipt-item-classification").value = suggestion.classification;
      }
      row.querySelector(".receipt-item-classification").addEventListener("change", () => {
        row.dataset.classificationExplicit = "true";
        refreshReceiptOverrideWarning();
      });
      row.querySelector(".receipt-item-category").addEventListener("change", () => { row.dataset.categoryExplicit = "true"; refreshReceiptOverrideWarning(); });
    });
    app.querySelector("#receiptAccount").addEventListener("change", syncReceiptWantOwners);
    app.querySelector("#recordOwner")?.addEventListener("change", syncReceiptWantOwners);
    refreshReceiptOverrideWarning();
  }
  app.querySelector("#receiptApplyCategory")?.addEventListener("change", (event) => {
    if (!event.currentTarget.value) return;
    app.querySelectorAll(".receipt-item-category").forEach((select) => { select.value = event.currentTarget.value; select.closest(".receipt-item-row").dataset.categoryExplicit = "true"; });
    refreshReceiptOverrideWarning();
  });
  app.querySelectorAll(".receipt-item-name").forEach((input)=>input.addEventListener("input",()=>{
    const row=input.closest(".receipt-item-row");
    if(row?.querySelector(".receipt-item-kind")?.value === "discount") return;
    const suggestion=suggestMark(app.querySelector("#receiptMerchant")?.value,input.value,row?.querySelector(".receipt-item-category")?.value);
    if(!row)return;
    row.querySelector(".classification-suggestion").textContent=`Suggestion: ${suggestion.classification||"Unclassified"} / ${categoryLabel(suggestion.category)} · ${suggestion.source} · ${suggestion.confidence}; confirm before saving`;
    if(suggestion.classification && row.dataset.classificationExplicit !== "true")row.querySelector(".receipt-item-classification").value=suggestion.classification;
    if(suggestion.category && row.dataset.categoryExplicit !== "true")row.querySelector(".receipt-item-category").value=suggestion.category;
    refreshReceiptOverrideWarning();
  }));
  app.querySelector("#receiptMerchant")?.addEventListener("input",()=>{
    app.querySelectorAll(".receipt-item-name").forEach((input)=>{
      const row=input.closest(".receipt-item-row");
      if(row.querySelector(".receipt-item-kind")?.value === "discount") return;
      const suggestion=suggestMark(app.querySelector("#receiptMerchant").value,input.value,row.querySelector(".receipt-item-category").value);
      row.querySelector(".classification-suggestion").textContent=`Suggestion: ${suggestion.classification||"Unclassified"} / ${categoryLabel(suggestion.category)} · ${suggestion.source} · ${suggestion.confidence}; confirm before saving`;
      if(suggestion.classification && row.dataset.classificationExplicit !== "true")row.querySelector(".receipt-item-classification").value=suggestion.classification;
      if(row.dataset.categoryExplicit !== "true")row.querySelector(".receipt-item-category").value=suggestion.category;
    });
    refreshReceiptOverrideWarning();
  });
  app.querySelectorAll("#receiptTotal,.receipt-item-quantity,.receipt-item-price").forEach((input)=>
    input.addEventListener("input",()=>{if(input.id==="receiptTotal")receiptTotalTouched=true;refreshReceiptTotals();}));
  app.querySelectorAll("[data-remove-receipt-item]").forEach(button=>button.addEventListener("click",()=>{
    receiptDraft=readReceiptDraft();
    receiptDraft.items.splice(Number(button.dataset.removeReceiptItem),1);
    render();bindModalEvents();
  }));
}
function readReceiptDraft() {
  const items=[...app.querySelectorAll(".receipt-item-row")].map((row,index)=>{
    const quantity=Number(row.querySelector(".receipt-item-quantity").value);
    const unitPriceCents=toCents(row.querySelector(".receipt-item-price").value||0);
    return {
      ...(receiptDraft?.items?.[index] || {}),
      name:row.querySelector(".receipt-item-name").value.trim(),
      quantity,
      unitPriceCents,
      lineTotalCents:Number.isSafeInteger(quantity)&&quantity>0?quantity*unitPriceCents:0,
      kind:row.querySelector(".receipt-item-kind").value,
      category:row.querySelector(".receipt-item-category").value,
      classification:row.querySelector(".receipt-item-classification").value,
      wantOwner:row.querySelector(".receipt-item-classification").value === "Wants" && row.querySelector(".receipt-want-owner").dataset.explicit === "true"
        ? row.querySelector(".receipt-want-owner").value : undefined,
      wantOwnerExplicit:row.querySelector(".receipt-want-owner").dataset.explicit === "true",
      classificationExplicit:row.dataset.classificationExplicit === "true",
      categoryExplicit:row.dataset.categoryExplicit === "true",
      classificationConfirmed:false
    };
  });
  return {
    merchant:app.querySelector("#receiptMerchant")?.value||"",
    ocrRawMerchant:receiptDraft?.ocrRawMerchant||"",
    date:app.querySelector("#receiptDate")?.value||"",
    accountId:app.querySelector("#receiptAccount")?.value||"",
    owner:app.querySelector("#recordOwner")?.value||"",
    receiptTotalCents:toCents(app.querySelector("#receiptTotal")?.value||0),
    items
  };
}
function syncReceiptWantOwners() {
  const account = state.accounts.find((item) => item.id === app.querySelector("#receiptAccount")?.value);
  app.querySelectorAll(".receipt-item-row").forEach((row) => {
    const choice = row.querySelector(".receipt-want-choice");
    const select = row.querySelector(".receipt-want-owner");
    if (!choice || !select) return;
    choice.hidden = row.querySelector(".receipt-item-classification").value !== "Wants";
    if (select.dataset.explicit !== "true" && account) select.value = account.owner;
  });
}
function refreshReceiptOverrideWarning() {
  const warning = app.querySelector("#receiptOverrideWarning");
  if (!warning) return;
  syncReceiptWantOwners();
  const overrides = [...app.querySelectorAll(".receipt-item-row")].map((row) => {
    if (row.querySelector(".receipt-item-kind").value === "discount") return "";
    const name = row.querySelector(".receipt-item-name").value.trim();
    const mark = row.querySelector(".receipt-item-classification").value;
    const suggestion = suggestMark(app.querySelector("#receiptMerchant").value, name, row.querySelector(".receipt-item-category").value);
    return name && suggestion.confidence === "high" && suggestion.classification && mark !== suggestion.classification
      ? `${name}: suggested ${suggestion.classification}, marked ${mark}` : "";
  }).filter(Boolean);
  warning.hidden = overrides.length === 0;
  warning.querySelector("p").textContent = overrides.length
    ? `This differs from a strong suggestion: ${overrides.join("; ")}. These marks determine which part of the budget counts the expense. Save anyway?` : "";
  warning.querySelector("input").checked = false;
}
function refreshReceiptTotals() {
  const items=[...app.querySelectorAll(".receipt-item-row")].map((row)=>{
    const quantity=Number(row.querySelector(".receipt-item-quantity").value);
    const unitPriceCents=toCents(row.querySelector(".receipt-item-price").value||0);
    const cents=Number.isSafeInteger(quantity)&&quantity>0?quantity*unitPriceCents:0;
    row.querySelector(".receipt-line-total").textContent=cad(fromCents(cents));
    return cents;
  });
  const total=items.reduce((sum,cents)=>sum+cents,0);
  const totalInput=app.querySelector("#receiptTotal");
  if(totalInput&&modal==="receipt-entry"&&!receiptTotalTouched)totalInput.value=fromCents(total).toFixed(2);
  const receiptTotal=toCents(totalInput?.value||0);
  const difference=receiptTotal-total;
  app.querySelector("#receiptItemsTotal").textContent=cad(fromCents(total));
  app.querySelector("#receiptDifference").textContent=`Difference: ${cad(fromCents(difference))}`;
  const validation=app.querySelector("#receiptValidation");
  validation.classList.toggle("receipt-mismatch",difference!==0);
  validation.textContent=difference===0
    ?"Item total and receipt total agree."
    :`Items ${difference>0?"are short":"exceed"} by ${cad(fromCents(Math.abs(difference)))}. Saving is blocked until they agree.`;
}
function receiptCorrectionKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function parseReceiptText(text, corrections = []) {
  const lines=String(text||"").split(/\r?\n/).map(line=>line.replace(/\s+/g," ").trim()).filter(Boolean);
  const datePattern=/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b|\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b|\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+(20\d{2})\b/i;
  const dateCandidates=[];
  const anchors=[];
  lines.forEach((line,index)=>{
    if(/\b(?:TOTAL|BALANCE DUE|PAYMENT|VISA|MASTERCARD|DEBIT|CREDIT|APPROVED|CARD)\b/i.test(line))anchors.push(index);
  });
  let date=householdDate();
  let rawMerchant="";
  let taxCents=0;
  let receiptTotalCents=null;
  const items=[];
  const parsedDate=(match)=>{
    let parts;
    if(match[1]) parts=[match[1],match[2],match[3]];
    else if(match[4]){let year=Number(match[6]);if(year<100)year+=2000;parts=[year,match[4],match[5]];}
    else {const months=["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];parts=[match[9],months.indexOf(match[8].toUpperCase())+1,match[7]];}
    const candidate=`${String(parts[0]).padStart(4,"0")}-${String(parts[1]).padStart(2,"0")}-${String(parts[2]).padStart(2,"0")}`;
    const [year,month,day]=candidate.split("-").map(Number);
    const check=new Date(Date.UTC(year,month-1,day));
    return check.getUTCFullYear()===year&&check.getUTCMonth()===month-1&&check.getUTCDate()===day?candidate:null;
  };
  for(const [index,line] of lines.entries()){
    const dateMatch=line.match(datePattern);
    if(dateMatch){const candidate=parsedDate(dateMatch);if(candidate)dateCandidates.push({date:candidate,index,transactionDate:/\b(?:date|payment|transaction|sale)\b/i.test(line)});}
    const amountMatch=line.match(/(?:\$?\s*)(\d{1,5}[.,]\d{2})\s*(?:[A-Z])?$/i);
    const amountCents=amountMatch?toCents(amountMatch[1].replace(",", ".")):null;
    if(/\b(?:TOTAL|BALANCE DUE)\b/i.test(line)&&amountCents!==null){receiptTotalCents=amountCents;continue;}
    if(/\b(?:HST|GST|PST|TAX)\b/i.test(line)&&amountCents!==null){taxCents+=amountCents;continue;}
    if(/\b(?:SUBTOTAL|TOTAL|BALANCE DUE|CHANGE|CASH|DEBIT|CREDIT|VISA|MASTERCARD|APPROVED|SAVINGS|ITEMS SOLD)\b/i.test(line))continue;
    const addressLike=/\b(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|suite|unit|mall|shopping centre|plaza)\b/i.test(line) ||
      /^\d{2,}\s/.test(line) || /\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/i.test(line);
    if(!rawMerchant&&/[A-Z]{3}/i.test(line)&&amountCents===null&&!dateMatch&&!addressLike&&
      !/\b(?:receipt|invoice|cashier|terminal|subtotal|total|thank you)\b/i.test(line))rawMerchant=line.slice(0,120);
    if(amountCents===null||amountCents<=0||!/[A-Z]/i.test(line))continue;
    const name=line.slice(0,amountMatch.index).replace(/^[\d\s.*#-]+/,"").replace(/\s+\d+\s*[xX]\s*$/,"").trim();
    if(name.length<2||/^(?:TOTAL|SUBTOTAL|TAX|HST|GST|PST)$/i.test(name))continue;
    const category=/detergent|cleaner|disinfect|soap|paper towel|toilet paper|garbage bag/i.test(name)?"Housing":
      /\b(apple|banana|bread|milk|egg|cheese|meat|chicken|beef|produce|vegetable|fruit|grocery|snack|chip|cereal|coffee|tea|juice|water)\b/i.test(name)?"Food":
      /\b(book|toy|shirt|shoe|clothing|gift|electronics|phone|notebook)\b/i.test(name)?"Miscellaneous / Irregular":
      /\b(gas|fuel|transit|bus|parking)\b/i.test(name)?"Transportation":"Miscellaneous / Irregular";
    items.push({name:name.slice(0,100),ocrRawName:name.slice(0,120),quantity:1,unitPriceCents:amountCents,lineTotalCents:amountCents,category,ocrSuggestedCategory:category});
  }
  if(taxCents>0)items.push({name:"Sales tax",quantity:1,unitPriceCents:taxCents,lineTotalCents:taxCents,category:items[0]?.category||"Food"});
  const closestDate = dateCandidates.slice().sort((left,right)=>{
    const distance=(candidate)=>anchors.length?Math.min(...anchors.map((anchor)=>Math.abs(candidate.index-anchor))):candidate.index;
    return Number(right.transactionDate)-Number(left.transactionDate) || distance(left)-distance(right);
  })[0];
  if(closestDate)date=closestDate.date;
  const merchantKey=receiptCorrectionKey(rawMerchant);
  const merchantCorrection=corrections.find((rule)=>rule.kind==="merchant"&&receiptCorrectionKey(rule.rawText)===merchantKey);
  const merchant=merchantCorrection?.correctedText||rawMerchant;
  for(const item of items){
    if(!item.ocrRawName)continue;
    const categoryCorrection=corrections.find((rule)=>rule.kind==="category"&&
      receiptCorrectionKey(rule.rawMerchant)===merchantKey&&receiptCorrectionKey(rule.rawText)===receiptCorrectionKey(item.ocrRawName));
    if(categoryCorrection)item.category=categoryLabel(categoryCorrection.correctedText);
    item.ocrSuggestedCategory=item.category;
  }
  const itemsTotalCents=items.reduce((sum,item)=>sum+item.lineTotalCents,0);
  return {merchant,ocrRawMerchant:rawMerchant,date,receiptTotalCents:receiptTotalCents??itemsTotalCents,items};
}
async function scanReceiptImage(event) {
  const file=event.target.files?.[0];
  if(!file)return;
  const status=app.querySelector("#receiptOcrStatus");
  if(!(file.type.startsWith("image/")||file.type==="application/pdf")||file.type==="image/svg+xml"||file.size>1_500_000){
    status.textContent="Choose a photo or PDF no larger than 1.5 MB.";return;
  }
  status.textContent="Keeping the original file with this expense…";
  try{
    const dataUrl=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result));
      reader.onerror=()=>reject(reader.error||new Error("Could not read the selected file."));
      reader.readAsDataURL(file);
    });
    receiptAttachmentDraft={name:file.name,type:file.type,bytes:file.size,dataUrl,status:"Original receipt file is attached."};
    if(file.type==="application/pdf"){
      receiptAttachmentDraft.status="PDF attached. Add or correct its line items below; this browser reader scans photos, not PDF pages.";
      render();bindModalEvents();return;
    }
    if(!window.Tesseract?.recognize){
      receiptAttachmentDraft.status="Photo attached. On-device OCR did not load, so enter or correct the items manually.";
      render();bindModalEvents();return;
    }
    status.textContent="Reading receipt on this device…";
    const result=await window.Tesseract.recognize(file,"eng",{logger:message=>{
      if(message.status==="recognizing text")status.textContent=`Reading receipt… ${Math.round((message.progress||0)*100)}%`;
    }});
    const parsed=parseReceiptText(result.data.text,state.receiptCorrections||[]);
    receiptDraft={...readReceiptDraft(),...parsed,accountId:app.querySelector("#receiptAccount")?.value||receiptDraft?.accountId||""};
    receiptTotalTouched=true;
    receiptAttachmentDraft.status=receiptDraft.items.length
      ?`Found ${receiptDraft.items.length} possible line items. Review and correct them before saving.`
      :"Photo attached. Could not confidently find line items; enter them manually below.";
    render();bindModalEvents();
    refreshReceiptTotals();
  }catch(error){
    status.textContent=`Could not read the file: ${error.message}`;
    console.error("Receipt OCR failed:",error);
  }
}
async function saveReceipt() {
  const receipt=readReceiptDraft();
  const itemsTotalCents=receipt.items.reduce((sum,item)=>sum+item.lineTotalCents,0);
  if(!receipt.merchant.trim()){showToast("Enter the store name.");return;}
  if(!receipt.accountId){showToast("Choose a payment account.");return;}
  if(!receipt.date||Number.isNaN(new Date(`${receipt.date}T12:00:00Z`).getTime())){showToast("Enter a valid receipt date.");return;}
  if(!receipt.items.length||receipt.items.some(item=>!item.name||!Number.isSafeInteger(item.quantity)||item.quantity<1||!Number.isSafeInteger(item.unitPriceCents)||!Number.isSafeInteger(item.lineTotalCents)||(item.kind==="item"&&item.unitPriceCents<0)||(item.kind==="discount"&&item.unitPriceCents>=0))){
    showToast("Enter a non-negative item price or a negative savings / discount amount, with a name and whole-number quantity.");return;
  }
  if(!Number.isSafeInteger(receipt.receiptTotalCents)||receipt.receiptTotalCents<=0||itemsTotalCents!==receipt.receiptTotalCents){
    refreshReceiptTotals();
    const difference=receipt.receiptTotalCents-itemsTotalCents;
    showToast(`Expense not saved. Items differ from the receipt by ${cad(fromCents(Math.abs(difference)))}.`);
    return;
  }
  const account=state.accounts.find((item)=>item.id===receipt.accountId);
  if(!account){showToast("The selected payment account is no longer available.");return;}
  if(!accountantOwnerMatches(app.querySelector("#receiptForm"), [receipt.accountId]))return;
  const overrideWarning = app.querySelector("#receiptOverrideWarning");
  if (overrideWarning && !overrideWarning.hidden && !app.querySelector("#receiptOverrideConfirmed").checked) {
    showToast("Confirm the classification exception before saving.");
    return;
  }
  const payload={
    merchant:receipt.merchant.trim(),
    requestId:receiptSubmissionId,
    date:receipt.date,
    accountId:account.id,
    owner:account.owner,
    receiptTotalCents:receipt.receiptTotalCents,
    items:receipt.items,
    ocrCorrections:{
      ...(receipt.ocrRawMerchant&&receiptCorrectionKey(receipt.ocrRawMerchant)!==receiptCorrectionKey(receipt.merchant)
        ?{merchant:{rawText:receipt.ocrRawMerchant,correctedText:receipt.merchant}}:{}),
      items:receipt.items.filter((item)=>item.ocrRawName&&item.category&&item.category!==item.ocrSuggestedCategory).map((item)=>({
        rawText:item.ocrRawName,
        correctedText:item.category,
        rawMerchant:receipt.ocrRawMerchant
      }))
    },
    classificationOverrideConfirmed: Boolean(overrideWarning && !overrideWarning.hidden && app.querySelector("#receiptOverrideConfirmed").checked),
    ...(receiptAttachmentDraft?{attachment:{
      name:receiptAttachmentDraft.name,
      type:receiptAttachmentDraft.type,
      dataUrl:receiptAttachmentDraft.dataUrl
    }}:{})
  };
  try{
    const response=await fetch("/api/receipts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const result=await response.json();
    if(!response.ok){showToast(result.error||"Could not save this expense.");return;}
    receiptDraft=null;receiptAttachmentDraft=null;receiptSubmissionId=null;modal="";
    state=result.state;render();
    showToast(`${receipt.items.length} reviewed line item(s) and the expense were saved.`);
  }catch(error){showToast(error.message||"Could not save this expense.");}
}
async function saveAccount(event) {
  event.preventDefault();
  const data=new FormData(event.currentTarget);
  const accountType=String(data.get("accountType")??"");
  const id=String(data.get("id")||"");
  const existing=state.accounts.find(account=>account.id===id);
  const originalType=existing?.accountType||existing?.bucket||(existing?.kind==="liability"?"":null);
  const kind=existing&&accountType===originalType?existing.kind:["Chequing","Savings","Emergency fund"].includes(accountType)?"cash":["TFSA","RRSP","FHSA","Non-Registered"].includes(accountType)?"investment":"liability";
  const balance=Number(data.get("balance"));
  const startingBalance=Number(data.get("startingBalance"));
  const aprText=String(data.get("apr")||"0").trim();
  const minimumRaw=String(event.currentTarget.elements.namedItem("minimumPayment").value||"").trim();
  const minimumPayment=minimumRaw===""?null:Number(minimumRaw);
  const noMinimumPayment=kind==="liability"&&data.get("noMinimumPayment")==="on";
  const statementValues=Object.fromEntries(["statementBalance","statementInterest","statementFees"].map((key)=>{
    const raw=String(data.get(key)||"").trim();
    return [key,raw===""?undefined:Number(raw)];
  }));
  const limit=Number(data.get("limit")||0);
  const acb=Number(data.get("acb")||0);
  const contributionRoomRaw=String(data.get("contributionRoom")||"").trim();
  const contributionRoom=contributionRoomRaw===""?null:Number(contributionRoomRaw);
  const dueDayRaw=String(data.get("dueDay")||"").trim();
  const dueDay=dueDayRaw===""?undefined:Number(dueDayRaw);
  const paymentMethod=String(data.get("paymentMethod")||"")||undefined;
  const deadlineDate=String(data.get("deadlineDate")||"")||undefined;
  if([balance,startingBalance,limit,acb,...Object.values(statementValues).filter((value)=>value!==undefined),...(contributionRoom===null?[]:[contributionRoom])].some(value=>!Number.isFinite(value)||value<0)||(minimumPayment!==null&&(!Number.isFinite(minimumPayment)||minimumPayment<0))||
    (dueDay!==undefined&&(!Number.isInteger(dueDay)||dueDay<1||dueDay>31))||
    (kind==="liability"&&!HouseholdMath.isNonNegativeDecimal(aprText,2))){showToast("Balances, payments, limits, and rates must be non-negative numbers with rates up to two decimal places.");return;}
  const paidFromAccountId=String(data.get("paidFromAccountId")||"")||undefined;
  if(paidFromAccountId&&!state.accounts.some((account)=>account.id===paidFromAccountId&&account.kind==="cash"&&!account.closed)){
    showToast("Choose an open cash account for the debt payment.");return;
  }
  const fixedApr=HouseholdMath.fixedDecimal(aprText, 2);
  const account={
    ...(existing||{}),id:id||`manual-${Date.now()}`,name:String(data.get("name")).trim(),
    institution:String(data.get("institution")||"Manual entry").trim()||"Manual entry",
    kind,...(existing&&existing.accountType===undefined&&accountType===originalType?{}:{accountType}),owner:String(data.get("owner")),balance:roundMoney(balance),closed:existing?.closed===true,
    ...(kind==="cash"?{assetLiquidity:"liquid"}:kind==="investment"?{assetLiquidity:"illiquid"}:{}),
    ...(kind==="cash"?{bucket:accountType==="Emergency fund"?"Emergency":accountType==="Savings"?"Savings":"Chequing"}:{}),
    ...(kind==="investment"?{acb:roundMoney(acb),manual:true,allocation:existing?.allocation||{Equities:50,ETFs:25,Bonds:20,Cash:5}}:{}),
    ...(kind==="liability"?{startingBalance:existing&&startingBalance===Number(existing.startingBalance??existing.balance??0)?existing.startingBalance:roundMoney(Math.max(balance,startingBalance)),apr:fixedApr,...(noMinimumPayment&&existing?{}:{minimumPayment:minimumPayment===null?undefined:roundMoney(minimumPayment),monthlyPayment:minimumPayment===null?undefined:roundMoney(minimumPayment)}),noMinimumPayment,limit:roundMoney(limit),dueDate:String(data.get("dueDate")||""),dueDay,paymentMethod,paidFromAccountId,deadlineDate,statementDate:String(data.get("statementDate")||"")}:{}),
    ...(kind==="liability"&&accountType==="Credit card"?statementValues:{}),
    ...(kind==="investment"&&contributionRoom!==null?{contributionRoom:roundMoney(contributionRoom)}:{}),
    ...(existing?{}:{manual:true})
  };
  if(existing)state.accounts[state.accounts.indexOf(existing)]=account;
  else state.accounts.push(account);
  if(!await persist())return;
  modal="";render();showToast(`${account.name} saved.`);
}
async function saveManualTransaction(event) {
  event.preventDefault();
  const data=new FormData(event.currentTarget);
  const amountValue=roundMoney(Number(data.get("amount")));
  const account=state.accounts.find(item=>item.id===data.get("accountId"));
  if(!account||!Number.isFinite(amountValue)||amountValue<=0){showToast("Choose an account and enter a positive amount.");return;}
  const entryType=String(data.get("type"));
  const type=entryType==="debt"?"transfer":entryType;
  const category=entryType==="debt"?"Debt repayment":String(data.get("category"));
  let payAllocationCents;
  if(entryType==="income"){
    const splitMode=String(data.get("incomeSplitMode")||"usual");
    if(splitMode==="usual")payAllocationCents=allocatePayCents(toCents(amountValue));
    else if(splitMode==="savings")payAllocationCents={Needs:0,Wants:0,"Debt Repayment":0,Savings:toCents(amountValue),Investments:0};
    else if(splitMode==="custom"){
      const inputs=PAY_ALLOCATION_FIELDS.map(([key,,field])=>[key,String(data.get(field)??"")]);
      if(inputs.some(([,value])=>!value.trim()||!HouseholdMath.isNonNegativeDecimal(value,2))){
        showToast("Enter five non-negative split amounts to the cent.");return;
      }
      const amounts=inputs.map(([key,value])=>[key,toCents(value)]);
      if(amounts.reduce((sum,[,cents])=>sum+cents,0)!==toCents(amountValue)){
        showToast(`Custom split amounts must add up to the income amount of ${cad(amountValue)}.`);return;
      }
      payAllocationCents=Object.fromEntries(amounts);
    }else{
      showToast("Choose a valid income split.");return;
    }
  }
  const debtAccount=entryType==="debt"?state.accounts.find(item=>item.id===data.get("debtAccountId")):null;
  if(!accountantOwnerMatches(event.currentTarget, [data.get("accountId"), ...(entryType==="debt"?[data.get("debtAccountId")]:[])]))return;
  if((entryType==="income"||entryType==="debt")&&account.kind!=="cash"){showToast("Choose a chequing or savings account for income and debt payments.");return;}
  if(entryType==="debt"&&(!debtAccount||debtAccount.kind!=="liability")){showToast("Choose the debt account being paid.");return;}
  const id=String(data.get("id")||"");
  const existing=state.transactions.find(item=>item.id===id);
  if (existing?.manual && existing.type === "transfer" && existing.category === "Debt repayment") {
    const response = await fetch(`/api/manual-debt-payments/${encodeURIComponent(existing.id)}`, {
      method:"PUT", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({ date:data.get("date"), amount:data.get("amount"), merchant:data.get("merchant"), sourceAccountId:account.id, debtAccountId:debtAccount.id })
    });
    const result = await response.json();
    if (!response.ok) { showToast(result.error || "Could not update debt payment."); return; }
    state = result.state; modal = ""; render(); showToast("Debt payment updated and balances adjusted.");
    return;
  }
  const previousAccount=existing?state.accounts.find(item=>item.name===existing.account&&item.owner===existing.owner):null;
  const previousDebt=existing?.debtAccountId?state.accounts.find(item=>item.id===existing.debtAccountId):null;
  const oldSourceEffect=existing?(existing.type==="income"?existing.amount:existing.type==="expense"?(previousAccount?.kind==="liability"?existing.amount:-existing.amount):existing.category==="Debt repayment"?-existing.amount:0):0;
  const oldDebtEffect=previousDebt&&existing?.category==="Debt repayment"?-existing.amount:0;
  const sourceBase=previousAccount?subtractMoney(previousAccount.balance,oldSourceEffect):roundMoney(account.balance);
  const sourceEffect=type==="income"?amountValue:type==="expense"?(account.kind==="liability"?amountValue:-amountValue):entryType==="debt"?-amountValue:0;
  const finalSource=fromCents(toCents(sourceBase)+toCents(sourceEffect));
  const debtBase=debtAccount?subtractMoney(debtAccount.balance,oldDebtEffect):0;
  const finalDebt=entryType==="debt"?subtractMoney(debtBase,amountValue):debtBase;
  if(finalSource<0||finalDebt<0){
    if(finalSource<0)showToast(`This entry is ${cad(amountValue)}, but ${account.name} has ${cad(sourceBase)} available; it would be short by ${cad(Math.abs(finalSource))}. Update the balance or choose another account.`);
    else showToast(`The payment is ${cad(amountValue)}, but ${debtAccount.name} owes ${cad(debtBase)}. The payment cannot exceed the debt balance.`);
    return;
  }
  if(previousAccount)previousAccount.balance=sourceBase;
  account.balance=finalSource;
  if(previousDebt)previousDebt.balance=debtBase;
  if(debtAccount){
    if(!debtAccount.startingBalance)debtAccount.startingBalance=debtBase;
    debtAccount.balance=finalDebt;
  }
  if(account.kind==="liability"&&!account.startingBalance&&type==="expense")account.startingBalance=subtractMoney(account.balance,amountValue);
  const suggestion=suggestMark(String(data.get("merchant")).trim(),"",category);
  const classification=entryType==="expense"?String(data.get("classification")||existing?.classification||suggestion.classification||"Wants"):existing?.classification;
  const wantOwnerControl=event.currentTarget.elements.namedItem("wantOwner");
  const updated={...(existing||{}),id:id||`manual-${Date.now()}`,date:String(data.get("date")),merchant:String(data.get("merchant")).trim(),amount:amountValue,category,type,owner:account.owner,account:account.name,status:"Actual",note:"Manual entry",manual:true,isPay:entryType==="income",...(entryType==="income"?{payAllocationCents}:{payAllocationCents:undefined}),...(entryType==="expense"?{classification,classificationSource:suggestion.source,classificationConfidence:suggestion.confidence,classificationConfirmed:existing?.classification===classification?existing.classificationConfirmed:suggestion.source==="answer rule"&&suggestion.confidence==="high"&&suggestion.classification===classification}:{}),...(entryType==="expense"&&classification==="Wants"&&wantOwnerControl?.dataset.explicit==="true"?{wantOwner:wantOwnerControl.value}:{}),...(entryType==="debt"?{debtAccountId:debtAccount.id,sourceAccountId:account.id}:{})};
  if(existing)state.transactions[state.transactions.indexOf(existing)]=updated;else state.transactions.unshift(updated);
  if(!await persist({classificationChangeReason:"Updated in the manual ledger form"}))return;
  modal="";render();showToast("Ledger entry and account balance saved.");
}
async function saveInvestmentContribution(event) {
  event.preventDefault();
  const data=new FormData(event.currentTarget);
  const investment=state.accounts.find((account)=>account.id===data.get("investmentAccountId")&&account.kind==="investment"&&!account.closed);
  const cash=state.accounts.find((account)=>account.id===data.get("cashAccountId")&&account.kind==="cash"&&!account.closed);
  const cents=toCents(data.get("amount"));
  const date=String(data.get("date")||"");
  if(!accountantOwnerMatches(event.currentTarget, [data.get("investmentAccountId"), data.get("cashAccountId")]))return;
  if(!investment||!cash||!Number.isSafeInteger(cents)||cents<=0||!date){showToast("Choose valid accounts, a positive amount, and a date.");return;}
  if(toCents(cash.balance)<cents){showToast(`This contribution is ${cad(fromCents(cents))}, but ${cash.name} has ${cad(cash.balance)} available; it is short by ${cad(fromCents(cents-toCents(cash.balance)))}.`);return;}
  cash.balance=fromCents(toCents(cash.balance)-cents);
  investment.balance=fromCents(toCents(investment.balance)+cents);
  state.transactions.unshift({
    id:crypto.randomUUID(),date,merchant:`Contribution · ${investment.accountType||investment.name}`,
    amount:fromCents(cents),category:"Investment contribution",owner:investment.owner,
    account:cash.name,sourceAccountId:cash.id,targetAccountId:investment.id,type:"transfer",status:"Actual",
    note:"Investment contribution · excluded from expenses",manual:true
  });
  if(await persist()){modal="";render();showToast("Contribution recorded in the investment account, ledger, and budget.");}
}
async function saveOpeningInvestmentContribution(event) {
  event.preventDefault();
  const form=event.currentTarget;
  const data=new FormData(form);
  const investment=state.accounts.find((account)=>account.id===data.get("investmentAccountId")&&account.kind==="investment"&&!account.closed);
  const cents=toCents(data.get("amount"));
  const date=String(data.get("date")||"");
  if(!investment||!Number.isSafeInteger(cents)||cents<=0||!accountantOwnerMatches(form,[investment.id])){
    showToast("Choose an investment account and enter a positive amount to the cent.");return;
  }
  const button=form.querySelector("button[type='submit']");
  if(button.disabled)return;
  button.disabled=true;
  try{
    const response=await fetch("/api/opening-investment-contributions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accountId:investment.id,amountCents:cents,date})});
    const result=await response.json();
    if(!response.ok){showToast(result.error||"Could not record this opening contribution.");return;}
    state=result.state;modal="";render();showToast("Opening contribution added to history; account balances were not changed.");
  }catch(error){showToast(error.message||"Could not record this opening contribution.");}
  finally{button.disabled=false;}
}
async function saveCardCredit(event) {
  event.preventDefault();
  const form=event.currentTarget;
  const data=new FormData(form);
  const debt=state.accounts.find((account)=>account.id===data.get("debtAccountId")&&account.kind==="liability"&&!account.closed);
  const cents=toCents(data.get("amount"));
  if(!debt||!Number.isSafeInteger(cents)||cents<=0||!accountantOwnerMatches(form,[debt.id])){
    showToast("Choose a debt account and enter a positive credit amount to the cent.");return;
  }
  const button=form.querySelector("button[type='submit']");
  if(button.disabled)return;
  button.disabled=true;
  try{
    const response=await fetch("/api/card-credits",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({debtAccountId:debt.id,amountCents:cents,date:data.get("date"),merchant:data.get("merchant")})});
    const result=await response.json();
    if(!response.ok){showToast(result.error||"Could not save this card credit.");return;}
    state=result.state;modal="";render();showToast("Card credit recorded; the liability was reduced without changing income or spending.");
  }catch(error){showToast(error.message||"Could not save this card credit.");}
  finally{button.disabled=false;}
}
async function toggleReceiptMatched(receiptId, matched) {
  if(!receiptId){showToast("Could not find this receipt proof record.");return;}
  try{
    const response=await fetch(`/api/receipts/${encodeURIComponent(receiptId)}/match-status`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({matched})});
    const result=await response.json();
    if(!response.ok){showToast(result.error||"Could not update receipt match status.");return;}
    state=result.state;render();
    showToast(matched?"Receipt marked matched to bank file.":"Receipt marked not matched.");
  }catch(error){showToast(error.message||"Could not update receipt match status.");}
}
async function saveSplit() {
  const transaction=state.transactions.find((item)=>item.id===modal.splitId);
  const receipt=receiptForTransaction(transaction);
  if(receipt?.items?.length){
    const categories=[...app.querySelectorAll(".split-item-category")];
    const classifications=[...app.querySelectorAll(".split-item-classification")];
    const reason=app.querySelector("#splitChangeReason")?.value.trim();
    if(categories.length!==receipt.items.length||classifications.length!==receipt.items.length){showToast("Choose a category and mark for every line item.");return;}
    if(!reason){showToast("Record a reason for changing item classifications or categories.");return;}
    const itemUpdates=receipt.items.map((item,index)=>({
      index,
      category:categories[index].value,
      classification:classifications[index].value,
      ...(classifications[index].value === "Wants" && app.querySelectorAll(".split-want-owner")[index].dataset.explicit === "true"
        ? {wantOwner:app.querySelectorAll(".split-want-owner")[index].value} : {}),
      confirmed:true
    }));
    const response=await fetch(`/api/transactions/${encodeURIComponent(transaction.id)}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({itemUpdates,reason})});
    const result=await response.json();
    if(!response.ok){showToast(result.error);return;}
    state=result.state;
    modal="";render();showToast("Item categories and marks saved. The expense total is unchanged.");
    return;
  }
  const lines=readSplitLines();
  if(toCents(sumMoney(lines.map((line)=>line.amount)))!==toCents(transaction.amount)){showToast("Split amounts must equal the transaction total.");return;}
  const response=await fetch(`/api/transactions/${encodeURIComponent(transaction.id)}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({splits:lines,category:lines[0].category})});
  const result=await response.json();
  if(!response.ok){showToast(result.error);return;}
  state=result.state;
  if(app.querySelector("#saveRule")?.checked){
    state.merchantRules.unshift({merchant:transaction.merchant,category:lines[0].category});
    if(!await persist())return;
  }
  modal="";render();showToast("Transaction split saved. Category totals remain tied to the original purchase.");
}
async function persist({classificationChangeReason, budgetCoverReason}={}) {
  try {
    const response=await fetch("/api/state",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({
      budget:state.budget,
      schedule:state.schedule,
      goals:state.goals,
      merchantRules:state.merchantRules,
      homeStock:state.homeStock,
      taxDeductions:state.taxDeductions,
      accounts:state.accounts,
      transactions:state.transactions,
      accountantMessage:state.accountantMessage,
      creditScoreHistory:state.creditScoreHistory,
      categoryAllocations:state.categoryAllocations,
      categoryPlanPercentages:state.categoryPlanPercentages,
      categoryBudgetAdjustments:state.categoryBudgetAdjustments,
      investmentRooms:state.investmentRooms,
      classificationChangeReason,
      budgetCoverReason,
      debtPlanExtraMonthly:state.debtPlanExtraMonthly,
      debtPlanMonthlyTarget:state.debtPlanMonthlyTarget
    })});
    const result=await response.json();
    if(!response.ok){showToast(result.error||"Could not save household changes.");await loadState();bindModalEvents();return false;}
    state=result.state;
    return true;
  } catch (error) {
    showToast(error.message||"Could not save household changes.");
    return false;
  }
}
async function checkPlaid() {
  const target=app.querySelector("#plaidResult");
  const environment=app.querySelector("#plaidEnvironment").value;
  const response=await fetch("/api/plaid/link-token",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({environment})});
  const result=await response.json();
  if(!response.ok){target.textContent=result.error;return;}
  if(!window.Plaid){target.textContent="Plaid Link could not load. Check your internet connection and retry.";return;}
  const handler=window.Plaid.create({
    token:result.linkToken,
    onSuccess:async(publicToken,metadata)=>{
      target.textContent="Securing your connection…";
      const exchange=await fetch("/api/plaid/exchange",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({publicToken,institution:metadata.institution?.name||"Connected institution",environment:result.environment})});
      const connected=await exchange.json();
      if(!exchange.ok){target.textContent=connected.error;return;}
      const sync=await fetch("/api/plaid/sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({itemId:connected.itemId})});
      const synced=await sync.json();
      if(!sync.ok){target.textContent=synced.error;return;}
      state=synced.state;modal="";render();showToast(`Connected ${connected.institution}; ${synced.imported} new transaction(s) synced.`);
    },
    onExit:(error)=>{if(error)target.textContent=error.display_message||error.error_message||"Plaid connection was not completed.";}
  });
  handler.open();
}
async function syncPlaid() {
  const response=await fetch("/api/plaid/sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({})});
  const result=await response.json();
  if(!response.ok){showToast(result.error);return;}
  state=result.state;render();showToast(`${result.imported} new Plaid transaction(s) synced.`);
}
function exportTaxCsv() {
  const rows=[["Date","Merchant","Category","Owner","Tag","Amount CAD"],...state.taxDeductions.filter((item)=>relevantOwner(item.owner)>0).map((item)=>[item.date,item.merchant,item.category,displayName(item.owner),item.tag,item.amount])];
  const csv=rows.map((row)=>row.map((value)=>`"${String(value).replace(/"/g,'""')}"`).join(",")).join("\r\n");
  const link=document.createElement("a");link.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));link.download="household-tax-receipts.csv";link.click();URL.revokeObjectURL(link.href);showToast("Tax receipt CSV exported.");
}

document.addEventListener("click",(event)=>{if(!event.target.closest(".term"))document.querySelectorAll(".term.open").forEach((item)=>item.classList.remove("open"));});
document.addEventListener("click", (event) => {
  if (event.target.matches?.("input[type=file]") && app.contains(event.target)) liveFilePickerOpen = true;
}, true);
document.addEventListener("change", (event) => {
  if (event.target.matches?.("input[type=file]")) liveFilePickerOpen = false;
}, true);
document.addEventListener("cancel", (event) => {
  if (event.target.matches?.("input[type=file]")) liveFilePickerOpen = false;
}, true);
window.addEventListener("focus", () => { setTimeout(() => {
  liveFilePickerOpen = false;
  if (liveRefreshDeferred) refreshWorkspace();
}, 0); });
document.addEventListener("focusout", () => { if (liveRefreshDeferred) setTimeout(refreshWorkspace, 100); });
["focusin", "input", "change", "pointerdown", "submit"].forEach((type) =>
  document.addEventListener(type, (event) => { if (app.contains(event.target)) liveUiRevision += 1; }, true));
setInterval(refreshWorkspace, 12000);
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !["transaction", "receipt-entry", "receipt-scan"].includes(modal)) return;
  event.preventDefault();
  if (receiptSaveInProgress || manualTransactionSaveInProgress) {
    showToast("Please wait while the entry is saving.");
    return;
  }
  modal = "";
  render();
});
(async function init(){
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch((error) => console.error("Could not register the app's offline shell:", error));
  }
  try {
    const namesResponse=await fetch("/api/profile-names");
    const namesResult=await namesResponse.json();
    if(!namesResponse.ok) throw new Error(namesResult.error||"Could not load profile names.");
    profileNames=namesResult.names;
    const response=await fetch("/api/session");
    const result=await response.json();
    if(!result.user){loginMarkup();return;}
    signedInUser=result.user;
    await loadState();
  } catch (error) {
    app.innerHTML=`<div class="empty-state">${esc(error.message || "Could not reach the finance server.")} Refresh this page to try again.</div>`;
  }
})();
