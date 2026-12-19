const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { scheduleHandler } = require("./extension-schedule");
const { actions } = require("./admin-audit");
const { state } = require("./audit-outcome");

const rule = { nome: "Dia", dias: "mon&tue", hora_inicial: "08:00", hora_final: "18:00" };

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE regra_horario_ramais(regra TEXT PRIMARY KEY,tenant_id INT,nome TEXT,dias TEXT,hora_inicial TEXT,hora_final TEXT);
    CREATE TABLE ramais_grupo_horario(regra TEXT,tenant_id INT,ramal TEXT,PRIMARY KEY(tenant_id,regra,ramal));
    CREATE TABLE ramais(endpoint_id TEXT PRIMARY KEY,tenant_id INT);
    INSERT INTO ramais VALUES ('101',1),('102',1),('201',2);
    INSERT INTO regra_horario_ramais VALUES ('r1-Dia',1,'Dia','mon&tue','08:00','18:00');
    INSERT INTO ramais_grupo_horario VALUES ('r1-Dia',1,'101');
  `);
  const events = [];
  // SQLite exercises the actual DML and rollback, but cannot test InnoDB row locks.
  const conn = {
    beginTransaction: async () => db.exec("BEGIN"),
    commit: async () => db.exec("COMMIT"),
    rollback: async () => db.exec("ROLLBACK"),
    release() {},
    async query(q, args) {
      let sql = (q.sql || q).replace(/ FOR UPDATE$/, "");
      if (sql.includes(" IN (?)"))
        sql = sql.replace("IN (?)", "IN (" + args[1].map(() => "?").join(",") + ")");
      if (sql.endsWith("VALUES ?"))
        sql = sql.replace("VALUES ?", "VALUES " + args[0].map(() => "(?,?,?)").join(","));
      return [db.prepare(sql).all(...args.flat(2))];
    },
  };
  const audit = {
    async recordInTransaction(c, event) {
      assert.equal(c, conn);
      assert.ok(actions.has(event.action));
      events.push(event);
    },
    committed() {},
  };
  const call = async (kind, body, regra = "r1-Dia", extra = {}) => {
    const res = {
      locals: {},
      code: 200,
      status(n) {
        this.code = n;
        return this;
      },
      json(data) {
        this.data = data;
      },
    };
    await scheduleHandler(
      { getConnection: async () => conn },
      kind,
      audit,
    )({ params: { regra }, tenantId: 1, authType: "user", userId: "u", body, ...extra }, res);
    if (res.code === 200) assert.equal(res.locals.adminAudit.auditCommitted, true);
    return res.code;
  };
  const members = () =>
    db
      .prepare("SELECT regra,ramal FROM ramais_grupo_horario ORDER BY ramal")
      .all()
      .map((r) => [r.regra, r.ramal]);
  return { call, members, events, audit, db };
}

test("invalid input, missing parent, unauthorized user and foreign endpoint preserve membership", async (t) => {
  const { call, members, events } = fixture(t);
  for (const ramais of [
    undefined,
    null,
    {},
    [null],
    [""],
    [101],
    ["201"],
    ["101", "999"],
    Array(1001).fill("101"),
  ])
    assert.equal(await call("members", { ramais }), 400);
  assert.equal(await call("members", { ramais: [] }, "missing"), 404);
  assert.equal(await call("members", { ramais: [] }, "r1-Dia", { tenantId: 2 }), 404);
  assert.equal(await call("delete", {}, "r1-Dia", { authType: "ramal" }), 403);
  assert.equal(await call("create", { ...rule, nome: "Extra", ramais: ["201"] }), 400);
  assert.deepEqual(members(), [["r1-Dia", "101"]]);
  assert.equal(events.length, 0);
});

test("same count replacement, deduplication, unchanged and explicit clear", async (t) => {
  const { call, events, members } = fixture(t);
  assert.equal(await call("members", { ramais: ["102", "102"] }), 200);
  assert.deepEqual(members(), [["r1-Dia", "102"]]);
  assert.equal(events[0].action, "extension_schedule.members");
  assert.equal(state(events[0], events[0].changes).outcome, "success");
  assert.doesNotMatch(JSON.stringify(events[0].changes), /101|102/);
  assert.equal(await call("members", { ramais: ["102"] }), 200);
  assert.equal(state(events[1], events[1].changes).outcome, "unchanged");
  assert.equal(await call("members", { ramais: [] }), 200);
  assert.deepEqual(members(), []);
});

test("create, rename with and without replacement, delete", async (t) => {
  const { call, members, events } = fixture(t);
  assert.equal(await call("update", { ...rule, nome: "Noite" }), 200);
  assert.deepEqual(members(), [["r1-Noite", "101"]]);
  assert.equal(await call("update", { ...rule, ramais: ["102"] }, "r1-Noite"), 200);
  assert.deepEqual(members(), [["r1-Dia", "102"]]);
  assert.equal(await call("delete"), 200);
  assert.deepEqual(members(), []);
  assert.equal(await call("create", { ...rule, ramais: ["102", "101"] }), 200);
  assert.deepEqual(members(), [
    ["r1-Dia", "101"],
    ["r1-Dia", "102"],
  ]);
  assert.equal(events.length, 4);
});

test("audit failure rolls back parent and collection for all four handlers", async (t) => {
  const { call, audit, members, db } = fixture(t);
  let attempts = 0;
  audit.recordInTransaction = async () => {
    attempts++;
    throw Error("audit offline");
  };
  for (const kind of ["create", "update", "delete", "members"]) {
    assert.equal(await call(kind, { ...rule, nome: "Nova", ramais: ["102"] }), 500);
    assert.deepEqual(members(), [["r1-Dia", "101"]]);
    assert.deepEqual(
      db
        .prepare("SELECT regra FROM regra_horario_ramais")
        .all()
        .map((r) => r.regra),
      ["r1-Dia"],
    );
  }
  assert.equal(attempts, 4);
});

test("unexpected child rows cannot be silently adopted", async (t) => {
  const { db, call, events } = fixture(t);
  db.exec("INSERT INTO ramais_grupo_horario VALUES ('r1-Nova',1,'101')");
  assert.equal(await call("create", { ...rule, nome: "Nova" }), 409);
  assert.equal(events.length, 0);
});
