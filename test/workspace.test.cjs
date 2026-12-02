const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdtemp, rm } = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const Workspace = require("../lib/workspace.cjs");

test("manual asset transfers edit and reverse both balances without changing other records", () => {
  const state = {
    accounts: [
      { id: "a", name: "Cash", kind: "cash", owner: "Partner A", balance: 100 },
      { id: "b", name: "Savings", kind: "cash", owner: "Partner B", balance: 20 },
      { id: "debt", name: "Debt", kind: "liability", owner: "Joint", balance: 10 }
    ],
    transactions: [{ id: "existing", type: "income", amount: 20 }]
  };
  const input = { date: "2026-12-01", amount: "12.50", sourceAccountId: "a", targetAccountId: "b", note: "" };
  Workspace.saveManualTransfer(state, input, null);
  const id = state.transactions[0].id;
  assert.deepEqual(state.accounts.map((account) => account.balance), [87.5, 32.5, 10]);
  assert.equal(state.transactions[0].category, "Internal transfer");
  Workspace.saveManualTransfer(state, { ...input, amount: "5.00" }, id);
  assert.deepEqual(state.accounts.map((account) => account.balance), [95, 25, 10]);
  assert.throws(() => Workspace.saveManualTransfer(state, { ...input, targetAccountId: "debt" }, id));
  Workspace.saveManualTransfer(state, null, id, true);
  assert.deepEqual(state.accounts.map((account) => account.balance), [100, 20, 10]);
  assert.deepEqual(state.transactions, [{ id: "existing", type: "income", amount: 20 }]);
});

test("empty workspace, partner-provisioned accountant permissions, messages, and reset", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "accountant-workspace-"));
  const socket = net.createServer();
  await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  const server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: { ...process.env, PORT: String(port), DATA_DIR: directory }, stdio: "ignore"
  });
  const base = `http://127.0.0.1:${port}`;
  const request = async (route, method = "GET", data, cookie = "") => {
    const response = await fetch(`${base}${route}`, {
      method,
      headers: { ...(data ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {})
    });
    return { response, data: await response.json() };
  };
  try {
    for (let count = 0; count < 60; count++) {
      try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const unprovisioned = await request("/api/login", "POST", { partner: "Accountant", passcode: "local-test-password" });
    assert.equal(unprovisioned.response.status, 401);
    assert.equal((await request("/api/accountant/status")).data.passcodeSet, false);
    const partner = await request("/api/login", "POST", { partner: "Partner A", passcode: "1234" });
    assert.equal(partner.response.status, 200);
    const partnerCookie = partner.response.headers.get("set-cookie").split(";")[0];
    let state = (await request("/api/state", "GET", null, partnerCookie)).data.state;
    for (const key of ["accounts", "transactions", "schedule", "groceryReceipts", "history"]) assert.equal(state[key].length, 0);
    assert.deepEqual(state.budget.map((entry) => entry.target), ["55.00", "5.00", "10.00", "15.00", "15.00"]);
    assert.equal((await request("/api/accountant/passcode", "POST", { passcode: "local-test-password" }, partnerCookie)).response.status, 200);
    assert.equal((await request("/api/accountant/status")).data.passcodeSet, true);
    assert.equal((await request("/api/login", "POST", { partner: "Accountant", passcode: "1234" })).response.status, 401);
    const login = await request("/api/login", "POST", { partner: "Accountant", passcode: "local-test-password" });
    assert.equal(login.response.status, 200);
    const accountantCookie = login.response.headers.get("set-cookie").split(";")[0];
    state = (await request("/api/state", "GET", null, accountantCookie)).data.state;
    assert.equal(state.accountantPasscodeSet, true);
    assert.equal(state.accountantCredential, undefined);
    assert.equal((await request("/api/accountant/passcode", "POST", { passcode: "another-password" }, accountantCookie)).response.status, 403);
    const note = await request("/api/accountant-messages", "POST", { title: "Test", body: "A note" }, accountantCookie);
    assert.equal(note.response.status, 201);
    assert.equal(note.data.state.accountantMessages[0].author, "Accountant");
    const message = note.data.state.accountantMessages[0];
    const edited = await request(`/api/accountant-messages/${message.id}`, "PATCH", { title: "Edited", body: "Updated" }, accountantCookie);
    assert.equal(edited.data.state.accountantMessages[0].updatedBy, "Accountant");
    assert.equal((await request(`/api/accountant-messages/${message.id}`, "DELETE", null, accountantCookie)).response.status, 200);
    const records = {
      accounts: [{ id: "cash", name: "Cash", kind: "cash", accountType: "Chequing", owner: "Partner A", balance: 90 }],
      transactions: [{ id: "expense", date: "2026-01-01", merchant: "Store", amount: 10, category: "Shopping", owner: "Partner A", accountId: "cash", account: "Cash", type: "expense", status: "Actual", classification: "Wants" }]
    };
    const saved = await request("/api/state", "PUT", records, accountantCookie);
    assert.equal(saved.response.status, 200);
    assert.ok(saved.data.state.classificationChanges.some((entry) => entry.changedBy === "Accountant" && entry.target === "transactions:expense"));
    const rejectedReset = await request("/api/start-fresh", "POST", { passcode: "wrong" }, accountantCookie);
    assert.equal(rejectedReset.response.status, 401);
    assert.equal((await request("/api/state", "GET", null, accountantCookie)).data.state.transactions.length, 1);
    const flag = await request("/api/accountant-flags", "PUT", { id: "test-flag", status: "dealt with" }, accountantCookie);
    assert.equal(flag.data.state.accountantFlags["test-flag"].changedBy, "Accountant");
    const created = await request("/api/return-tasks", "POST", { transactionId: "expense" }, accountantCookie);
    assert.equal(created.response.status, 201);
    const taskId = created.data.task.id;
    const taskEdit = await request(`/api/return-tasks/${taskId}`, "PATCH", { returnBy: "2026-02-01" }, accountantCookie);
    assert.equal(taskEdit.data.task.updatedBy, "Accountant");
    assert.equal(taskEdit.data.task.returnBy, "2026-02-01");
    assert.equal((await request(`/api/return-tasks/${taskId}`, "PATCH", { status: "Kept", reason: "" }, accountantCookie)).response.status, 400);
    const returned = await request(`/api/return-tasks/${taskId}`, "PATCH", { status: "Returned" }, accountantCookie);
    assert.equal(returned.data.task.closedBy, "Accountant");
    assert.equal(returned.data.state.transactions.find((entry) => entry.refundFor === "expense").amountCents, 1000);
    assert.equal(returned.data.state.transactions.find((entry) => entry.id === "expense").refundedCents, 1000);
    assert.equal(returned.data.state.accounts[0].balanceCents, 10000);
    const deletedTask = await request(`/api/return-tasks/${taskId}`, "DELETE", null, accountantCookie);
    assert.equal(deletedTask.response.status, 200);
    assert.equal(deletedTask.data.state.transactions.find((entry) => entry.refundFor === "expense").amountCents, 1000);
    const fresh = await request("/api/start-fresh", "POST", { passcode: "1234" }, accountantCookie);
    assert.equal(fresh.response.status, 200);
    assert.equal(fresh.data.state.accountantMessages.length, 0);
    assert.equal(fresh.data.state.accounts.length, 0);
    assert.equal(fresh.data.state.transactions.length, 0);
    assert.equal(fresh.data.state.returnTasks.length, 0);
    assert.equal((await request("/api/login", "POST", { partner: "Accountant", passcode: "local-test-password" })).response.status, 200);
  } finally {
    server.kill();
    await rm(directory, { recursive: true, force: true });
  }
});
