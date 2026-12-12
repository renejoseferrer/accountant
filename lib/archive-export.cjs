const path = require("node:path");
const crypto = require("node:crypto");

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function csvCell(value) {
  let text = String(value ?? "");
  if (typeof value !== "number" && /^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function safeFilePart(value) {
  return String(value || "receipt").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "receipt";
}

function displayOwner(state, owner) {
  if (owner === "Joint") return "Joint";
  return state.profileNames?.[owner] || owner || "";
}

function recordRows(state) {
  const rows = [["Date", "Owner", "Account", "Store / name", "Category", "Need / want", "Amount (CAD)", "Item lines"]];
  const receipts = new Map();
  for (const receipt of state.groceryReceipts || []) {
    if (receipt.expenseTransactionId) receipts.set(receipt.expenseTransactionId, receipt);
    receipts.set(receipt.id, receipt);
  }
  const exportedReceipts = new Set();
  for (const transaction of state.transactions || []) {
    if (transaction.status === "Superseded") continue;
    const receipt = receipts.get(transaction.id) || receipts.get(transaction.receiptId);
    if (receipt?.items?.length) {
      exportedReceipts.add(receipt.id);
      for (const item of receipt.items) {
        rows.push([transaction.date, displayOwner(state, transaction.owner), transaction.account, receipt.merchant,
          item.category || item.bucket || transaction.category, item.classification || "",
          Number(item.lineTotalCents ?? item.amountCents ?? 0) / 100, item.name]);
      }
    } else if (transaction.splits?.length) {
      for (const split of transaction.splits) {
        rows.push([transaction.date, displayOwner(state, transaction.owner), transaction.account, transaction.merchant,
          split.category || transaction.category, split.classification || "", Number(split.amount), split.name || ""]);
      }
    } else {
      rows.push([transaction.date, displayOwner(state, transaction.owner), transaction.account, transaction.merchant,
        transaction.category, transaction.classification || "", Number(transaction.amount), ""]);
    }
  }
  for (const account of state.accounts || []) {
    rows.push(["", displayOwner(state, account.owner), account.name, account.name, account.accountType || account.kind,
      "", Number(account.balance || 0), "Account balance"]);
  }
  for (const item of state.schedule || []) {
    const account=(state.accounts||[]).find((entry)=>entry.id===item.paidFromAccountId);
    rows.push([item.date, displayOwner(state, item.owner), account?.name||"", item.name, item.type === "income" ? "Expected income" : "Repeating bill",
      "", Number(item.amount || 0), `${item.cadence || ""}${item.active === false ? " (ended)" : ""}`]);
  }
  for(const receipt of state.groceryReceipts||[]){
    if(exportedReceipts.has(receipt.id)||!receipt.items?.length)continue;
    const account=(state.accounts||[]).find((entry)=>entry.id===receipt.accountId);
    for(const item of receipt.items)rows.push([receipt.date,displayOwner(state,receipt.owner),account?.name||"",receipt.merchant,
      item.category||item.bucket||"Expense",item.classification||"",Number(item.lineTotalCents??item.amountCents??0)/100,item.name]);
  }
  for (const item of state.taxDeductions || []) {
    rows.push([item.date, displayOwner(state, item.owner), "", item.merchant, item.category, "", Number(item.amount || 0), item.tag || ""]);
  }
  for (const entry of state.openingInvestmentContributions || []) {
    const account = (state.accounts || []).find((item) => item.id === entry.accountId);
    rows.push([entry.date || "", displayOwner(state, entry.owner || account?.owner), account?.name || "", "Opening investment contribution",
      "Investment contribution", "", Number(entry.amountCents || 0) / 100, ""]);
  }
  for(const goal of state.goals||[])rows.push(["",displayOwner(state,goal.owner),"",goal.name,`Goal · ${goal.share}`,"",Number(goal.targetAmount||0),goal.status||"active"]);
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function zipEntries(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name.replace(/\\/g, "/"), "utf8");
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(0x21, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    local.push(header, name, data);

    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0x0800, 8);
    directory.writeUInt16LE(0, 10);
    directory.writeUInt16LE(0, 12);
    directory.writeUInt16LE(0x21, 14);
    directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(data.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, name);
    offset += header.length + name.length + data.length;
  }
  const centralBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, centralBytes, end]);
}

function buildArchive(state, createdAt = new Date().toISOString()) {
  const { accountantCredential, workspaceCredential, ...backupState } = state;
  const snapshot = JSON.stringify(backupState);
  const backup = JSON.stringify({
    format: "ferrer-accounting-full-backup",
    version: 1,
    createdAt,
    sha256: crypto.createHash("sha256").update(snapshot).digest("hex"),
    snapshot
  });
  if (Buffer.byteLength(backup) > 128_000_000) {
    const error = new Error("This book is too large for a restorable download (maximum backup size is 128 MB).");
    error.status = 413;
    throw error;
  }
  const entries = [{ name: "backup.json", data: backup }, { name: "records.csv", data: recordRows(state) }];
  const usedNames = new Set();
  for (const receipt of state.groceryReceipts || []) {
    if (!receipt.attachmentDataBase64) continue;
    const date = safeFilePart(receipt.date || "undated");
    const merchant = safeFilePart(receipt.merchant);
    const amount = safeFilePart((Number(receipt.receiptTotalCents || receipt.expenseTotalCents || 0) / 100).toFixed(2));
    const suppliedExtension = path.extname(String(receipt.attachmentName || "")).toLowerCase();
    const extension = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf"]).has(suppliedExtension)
      ? suppliedExtension : receipt.attachmentType === "application/pdf" ? ".pdf" : ".jpg";
    let name = `receipts/${date}-${merchant}-${amount}${extension.toLowerCase()}`;
    if (usedNames.has(name)) name = `receipts/${date}-${merchant}-${amount}-${safeFilePart(receipt.id)}${extension.toLowerCase()}`;
    usedNames.add(name);
    entries.push({ name, data: Buffer.from(receipt.attachmentDataBase64, "base64") });
  }
  return zipEntries(entries);
}

module.exports = { buildArchive };
