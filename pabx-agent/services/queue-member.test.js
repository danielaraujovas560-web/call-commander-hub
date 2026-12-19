const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { memberHandler } = require("./queue-member");
const { inspectMember, synchronize } = require("./queue-member-sync");
const { actions } = require("./admin-audit");
const { state } = require("./audit-outcome");

const iface = "Local/101@fila-membro";
const target = {
  queue: "sales",
  interface: iface,
  penalty: 4,
  tenant: "1",
  id: "a",
  operation: "update",
};

function fakeAmi() {
  const listeners = new Set();
  let serial = 0;
  const ami = {
    listeners,
    calls: [],
    penalty: null,
    nextActionId: () => String(++serial),
    onAmiEvent(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit(event) {
      for (const fn of listeners) fn(event);
    },
    async amiAction({ actionid, queue }) {
      const send = (event, data) => ami.emit({ actionid, queue, event, ...data });
      send("QueueParams");
      if (ami.penalty !== null)
        send("QueueMember", { location: iface, penalty: String(ami.penalty) });
      send("QueueStatusComplete");
    },
    async queueAdd(t) {
      ami.calls.push("add");
      ami.penalty = t.penalty;
    },
    async queueRemove() {
      ami.calls.push("remove");
      ami.penalty = null;
    },
    async queuePenalty(t) {
      ami.calls.push("priority");
      ami.penalty = t.penalty;
    },
  };
  return ami;
}

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE filas (tenant_id TEXT, name TEXT PRIMARY KEY);
    CREATE TABLE ramais (tenant_id INT, endpoint_id TEXT, nome TEXT, ramal TEXT);
    CREATE TABLE filas_agentes (id TEXT PRIMARY KEY, tenant_id TEXT, queue TEXT, interface TEXT,
      state_interface TEXT, penalty INT, membername TEXT, ramal TEXT, ativo INT DEFAULT 1,
      UNIQUE(tenant_id,queue,interface));
    INSERT INTO filas VALUES ('1','sales'),('2','other');
    INSERT INTO ramais VALUES (1,'101','Ana','01'),(2,'202','Bia','02');
  `);
  const ami = fakeAmi(),
    events = [],
    order = [];
  const query = async (q, args) => {
    try {
      return [db.prepare((q.sql || q).replace(/ FOR UPDATE$/, "")).all(...args)];
    } catch (e) {
      if (/UNIQUE constraint/.test(e.message)) e.code = "ER_DUP_ENTRY";
      throw e;
    }
  };
  const conn = {
    query,
    beginTransaction: async () => db.exec("BEGIN"),
    rollback: async () => db.exec("ROLLBACK"),
    commit: async () => {
      db.exec("COMMIT");
      order.push("commit");
    },
    release() {
      order.push("release");
    },
  };
  const pool = {
    getConnection: async () => conn,
    query: (...args) => {
      order.push("postcommit");
      return query(...args);
    },
  };
  const audit = {
    async recordInTransaction(c, event) {
      assert.equal(c, conn);
      assert.ok(actions.has(event.action));
      order.push("audit");
      events.push(event);
    },
    committed() {},
    async record(event) {
      events.push(event);
      return true;
    },
  };
  async function call(kind, overrides = {}) {
    const req = {
      tenantId: 1,
      authType: "user",
      userId: "u",
      params: { name: "sales", id: events[0]?.resourceId },
      body: { ramal: "01", penalty: 4 },
      ...overrides,
    };
    const res = {
      locals: {},
      code: 200,
      status(code) {
        this.code = code;
        return this;
      },
      json(data) {
        this.data = data;
      },
    };
    await memberHandler(pool, ami, kind, audit)(req, res);
    return res;
  }
  return {
    call,
    ami,
    events,
    order,
    audit,
    rows: () => db.prepare("SELECT * FROM filas_agentes").all(),
  };
}

test("transaction, release, AMI and independent verification for add, penalty and removal", async (t) => {
  const { call, ami, order, events, rows } = fixture(t);
  const r = await call("create");
  assert.equal(r.data.applied, "confirmed");
  assert.equal(r.locals.adminAudit.auditCommitted, true);
  assert.deepEqual(order.slice(0, 4), ["audit", "commit", "release", "postcommit"]);
  assert.equal(rows()[0].interface, iface);
  assert.equal((await call("create")).code, 409);
  assert.equal((await call("update", { body: { penalty: 0 } })).data.applied, "confirmed");
  assert.equal(rows()[0].penalty, 0);
  assert.equal((await call("delete")).data.applied, "confirmed");
  assert.deepEqual(rows(), []);
  assert.deepEqual(ami.calls, ["add", "priority", "remove"]);
  assert.deepEqual(
    events.map((e) => e.action),
    ["create", "verify", "update", "verify", "delete", "verify"].map((k) => "queue_members." + k),
  );
  assert.ok(actions.has("queue_members.verify"));
  assert.equal(state(events[1], null).outcome, "success");
});

test("invalid penalty, foreign queue, extension, member and softphone cannot write", async (t) => {
  const { call, ami, rows } = fixture(t);
  assert.equal((await call("create", { authType: "ramal" })).code, 403);
  assert.equal((await call("create", { params: { name: "other" } })).code, 404);
  assert.equal((await call("create", { body: { ramal: "02" } })).code, 404);
  for (const penalty of [null, -1, 101, 1.5, "1"]) {
    assert.equal((await call("create", { body: { penalty, ramal: "01" } })).code, 400);
  }
  await call("create");
  assert.equal((await call("update", { tenantId: 2 })).code, 404);
  assert.equal((await call("delete", { tenantId: 2 })).code, 404);
  assert.equal(rows().length, 1);
  assert.deepEqual(ami.calls, ["add"]);
});

test("failed transactional audit prevents all AMI writes and restores SQL state", async (t) => {
  const { call, audit, rows, ami } = fixture(t);
  const record = audit.recordInTransaction;
  audit.recordInTransaction = async () => {
    throw Error("offline");
  };
  assert.equal((await call("create")).code, 500);
  assert.deepEqual(rows(), []);
  audit.recordInTransaction = record;
  await call("create");
  audit.recordInTransaction = async () => {
    throw Error("offline");
  };
  assert.equal((await call("update", { body: { penalty: 7 } })).code, 500);
  assert.equal((await call("delete")).code, 500);
  assert.equal(rows()[0].penalty, 4);
  assert.deepEqual(ami.calls, ["add"]);
});

test("AMI offline leaves committed data with unverified observation, no blind retry", async (t) => {
  const { call, ami, rows, events } = fixture(t);
  ami.queueAdd = async () => {
    ami.calls.push("failed");
    throw Error("offline");
  };
  ami.amiAction = async () => {
    throw Error("offline");
  };
  const r = await call("create");
  assert.equal(r.data.persisted, true);
  assert.equal(r.data.applied, "unverified");
  assert.equal(state(events[1], null).outcome, "unverified");
  assert.equal(rows().length, 1);
  assert.deepEqual(ami.calls, ["failed"]);
  assert.equal(ami.listeners.size, 0);
});

test("timeout, wrong queue, unrelated completion and missing member fields cannot prove absence", async () => {
  const ami = fakeAmi();
  for (const mode of ["partial", "other", "malformed"]) {
    ami.amiAction = async ({ actionid }) => {
      ami.emit({ event: "QueueParams", actionid, queue: mode === "other" ? "other" : "sales" });
      if (mode === "malformed") ami.emit({ event: "QueueMember", actionid, queue: "sales" });
      ami.emit({
        event: "QueueStatusComplete",
        actionid: mode === "partial" ? "foreign" : actionid,
      });
    };
    assert.equal(await inspectMember(ami, target, 20), null);
    assert.equal(ami.listeners.size, 0);
  }
});

test("complete mismatch triggers one repair, stale target never overwrites a newer priority", async () => {
  const ami = fakeAmi(),
    pool = { query: async () => [[{ id: "a", penalty: 4 }]] };
  ami.queuePenalty = async () => {
    ami.calls.push("priority");
  };
  assert.equal(await synchronize(pool, ami, target), true);
  assert.deepEqual(ami.calls, ["priority", "add"]);
  pool.query = async () => [[{ id: "a", penalty: 9 }]];
  assert.equal(await synchronize(pool, ami, target), false);
  assert.equal(ami.calls.length, 2);
  assert.equal(ami.listeners.size, 0);
});

test("second failure stops retries, lost reply with matching state is confirmed", async () => {
  const ami = fakeAmi(),
    pool = { query: async () => [[{ id: "a", penalty: 4 }]] };
  ami.penalty = 3;
  ami.queuePenalty = async () => {
    ami.calls.push("attempt");
    throw Error("lost");
  };
  assert.equal(await synchronize(pool, ami, target), false);
  assert.equal(ami.calls.length, 2);
  ami.penalty = 4;
  assert.equal(await synchronize(pool, ami, target), true);
  assert.equal(ami.calls.length, 3);
});

test("overlapping changes on the same interface converge to the last committed priority", async () => {
  const ami = fakeAmi();
  let current = 4,
    entered,
    release;
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const pool = { query: async () => [[{ id: "a", penalty: current }]] };
  ami.queuePenalty = async (t) => {
    ami.calls.push(t.penalty);
    if (t.penalty === 4) {
      entered();
      await gate;
    }
    ami.penalty = t.penalty;
  };
  const first = synchronize(pool, ami, target);
  await started;
  current = 8;
  const second = synchronize(pool, ami, { ...target, penalty: 8 });
  release();
  assert.deepEqual(await Promise.all([first, second]), [false, true]);
  assert.deepEqual(ami.calls, [4, 8]);
  assert.equal(ami.penalty, 8);
});

test("concurrent observations ignore unrelated members and release subscriptions", async () => {
  const ami = fakeAmi();
  const requests = [];
  ami.amiAction = async (a) => {
    requests.push(a);
  };
  const first = inspectMember(ami, target);
  const second = inspectMember(ami, target);
  await Promise.resolve();
  for (const { actionid, queue } of requests.reverse()) {
    ami.emit({ actionid, queue, event: "QueueParams" });
    if (actionid === requests[0].actionid)
      ami.emit({ actionid, queue, event: "QueueMember", interface: iface, penalty: "0" });
    ami.emit({ actionid, event: "QueueStatusComplete" });
  }
  assert.deepEqual(await first, { member: null });
  assert.deepEqual(await second, { member: { penalty: 0 } });
  assert.equal(ami.listeners.size, 0);
});
