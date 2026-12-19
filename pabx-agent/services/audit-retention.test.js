const test = require("node:test"),
  assert = require("node:assert/strict");
const { createRetention } = require("./audit-retention");
test("unlimited or invalid policy never deletes", async () => {
  for (const value of [null, "bad", "0"]) {
    const queries = [],
      conn = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          queries.push(sql);
          return [value === null ? [] : [{ valor: value }]];
        },
      };
    const r = createRetention({
      pool: { getConnection: async () => conn },
      audit: { init: async () => {} },
      dev: true,
    });
    await r.sweep();
    assert.ok(!queries.some((q) => q.startsWith("DELETE")));
  }
});
test("finite policy deletes only scoped old rows in bounded batches", async () => {
  const calls = [],
    conn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, args) => {
        calls.push([sql, args]);
        return sql.startsWith("DELETE") ? [{ affectedRows: 500 }] : [[{ valor: "30" }]];
      },
    };
  const r = createRetention({
    pool: { getConnection: async () => conn },
    audit: { init: async () => {} },
    dev: true,
    maxBatches: 2,
  });
  await r.sweep();
  const deletes = calls.filter((c) => c[0].startsWith("DELETE"));
  assert.equal(deletes.length, 2);
  assert.ok(
    deletes.every(
      (c) => c[0].includes("audit_admin_events_dev") && c[1][0] === 30 && c[1][1] === 500,
    ),
  );
});

test("DEV retention deletes only expired DEV rows and rechecks policy between batches", async (t) => {
  const db = new (require("node:sqlite").DatabaseSync)(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE config_geral(id INTEGER PRIMARY KEY,chave TEXT UNIQUE,valor);
  INSERT INTO config_geral VALUES(1,'auditoria.retencao.dev','30'),(2,'auditoria.retencao','30');
  CREATE TABLE audit_admin_events_dev(id INTEGER PRIMARY KEY,created_at INTEGER);
  CREATE TABLE audit_admin_events(id INTEGER PRIMARY KEY,created_at INTEGER);
  INSERT INTO audit_admin_events_dev VALUES(1,69),(2,69),(3,70),(4,95);
  INSERT INTO audit_admin_events VALUES(1,69);`);
  let committed = 0;
  const conn = {
    beginTransaction: async () => db.exec("BEGIN"),
    commit: async () => {
      db.exec("COMMIT");
      if (++committed === 1) db.exec("UPDATE config_geral SET valor='0' WHERE id=1");
    },
    rollback: async () => db.exec("ROLLBACK"),
    release() {},
    async query(sql, args) {
      if (sql.startsWith("SELECT"))
        return [db.prepare(sql.replace(/ FOR UPDATE$/, "")).all(...args)];
      assert.match(
        sql,
        /^DELETE FROM audit_admin_events_dev WHERE created_at<DATE_SUB\(NOW\(\),INTERVAL \? DAY\) ORDER BY created_at,id LIMIT \?$/,
      );
      const result = db
        .prepare(
          `DELETE FROM audit_admin_events_dev WHERE id IN
    (SELECT id FROM audit_admin_events_dev WHERE created_at<100-? ORDER BY created_at,id LIMIT ?)`,
        )
        .run(...args);
      return [{ affectedRows: result.changes }];
    },
  };
  const r = createRetention({
    pool: { getConnection: async () => conn, query: conn.query },
    audit: { init: async () => {} },
    dev: true,
    batch: 1,
  });
  await r.sweep();
  assert.equal((await r.status()).lastDeleted, 1);
  assert.deepEqual(
    db
      .prepare("SELECT id FROM audit_admin_events_dev ORDER BY id")
      .all()
      .map((x) => x.id),
    [2, 3, 4],
  );
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_admin_events").get().n, 1);
});

test("Saving the policy returns the committed result even without a post-commit read", async () => {
  let value = "0",
    committed = false;
  const conn = {
    beginTransaction: async () => {},
    commit: async () => {
      committed = true;
    },
    rollback: async () => {},
    release() {},
    async query(sql, args) {
      if (sql.startsWith("UPDATE")) {
        value = args[0];
        return [{}];
      }
      return [[{ id: 1, valor: value }]];
    },
  };
  const pool = {
    getConnection: async () => conn,
    query: async () => {
      throw Error("read unavailable");
    },
  };
  const r = createRetention({
    pool,
    audit: { init: async () => {}, recordInTransaction: async () => {}, committed() {} },
    dev: true,
  });
  const res = { locals: {} };
  const state = await r.save({ body: { days: 30, confirm: true }, headers: {} }, res);
  assert.equal(state.days, 30);
  assert.ok(committed);
  assert.ok(res.locals.adminAudit.auditCommitted);
});
