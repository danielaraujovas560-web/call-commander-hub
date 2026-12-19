const test = require("node:test"),
  assert = require("node:assert/strict");
const { createRepository } = require("./notification-settings-db");
test("MariaDB stores module flag and JSON settings as separate records, scoped to DEV", async () => {
  const rows = new Map(),
    calls = [];
  let committed = 0;
  const run = async (sql, args = []) => {
    calls.push(sql);
    if (sql.startsWith("SELECT id"))
      return [[...rows].map(([key, v], i) => ({ id: i + 1, chave: key }))];
    if (sql.startsWith("SELECT chave"))
      return [
        [...rows].filter(([key]) => args.includes(key)).map(([chave, valor]) => ({ chave, valor })),
      ];
    if (sql.startsWith("INSERT")) {
      rows.set(args[0], args[1]);
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith("UPDATE")) {
      const key = [...rows.keys()][args[1] - 1];
      rows.set(key, args[0]);
      return [{ affectedRows: 1 }];
    }
    throw Error(sql);
  };
  const conn = {
    query: run,
    beginTransaction: async () => {},
    commit: async () => {
      committed++;
    },
    rollback: async () => {},
    release: () => {},
  };
  const pool = { query: run, getConnection: async () => conn },
    repo = createRepository(pool, { dev: true });
  assert.deepEqual(await repo.load(), { monitorEnabled: null, details: null });
  const config = {
    monitorEnabled: true,
    notificationsEnabled: false,
    telegram: { enabled: true, token: "test-secret" },
  };
  await repo.save(config);
  assert.equal(committed, 1);
  const saved = await repo.load();
  assert.equal(saved.monitorEnabled, true);
  assert.equal(saved.details.telegram.token, "test-secret");
  assert.ok([...rows.keys()].every((k) => k.endsWith(".dev")));
  assert.ok(calls.some((x) => x.includes("INSERT INTO config_geral")));
});
test("DEV and production read different MariaDB keys", () => {
  const pool = {};
  const d = createRepository(pool, { dev: true }).keys,
    p = createRepository(pool, { dev: false }).keys;
  assert.notDeepEqual(d, p);
  assert.equal(p[0], "modulos.diagnostico");
});

test("Notification changes roll back on audit failure and retain omitted secrets", async (t) => {
  const db = new (require("node:sqlite").DatabaseSync)(":memory:");
  t.after(() => db.close());
  db.exec(
    "CREATE TABLE config_geral(id INTEGER PRIMARY KEY,chave TEXT UNIQUE,valor TEXT,tipo TEXT,descricao TEXT)",
  );
  const events = [];
  const query = async (sql, args = []) => {
    const st = db.prepare(sql.replace(/ FOR UPDATE$/, ""));
    return [sql.startsWith("SELECT") ? st.all(...args) : st.run(...args)];
  };
  const conn = {
    query,
    beginTransaction: () => db.exec("BEGIN"),
    rollback: () => db.exec("ROLLBACK"),
    commit() {
      db.exec("COMMIT");
      events.push("commit");
    },
    release() {},
  };
  const repository = createRepository({ query, getConnection: async () => conn }, { dev: true });
  const service = require("./notification-service").createService({
    filename: ":memory:",
    repository,
    baileys: {},
  });
  const patch = { telegram: { token: "123:test-secret" } };
  await assert.rejects(
    service.save(patch, {
      stage() {
        throw Error("audit unavailable");
      },
    }),
    /audit unavailable/,
  );
  assert.equal((await repository.load()).details, null);
  assert.equal(service.settings().telegram.tokenConfigured, false);
  const transaction = {
    stage(c, diff) {
      assert.equal(c, conn);
      assert.doesNotMatch(JSON.stringify(diff), /test-secret/);
      events.push("stage");
    },
    committed() {
      events.push("committed");
    },
  };
  await service.save(patch, transaction);
  assert.deepEqual(events, ["stage", "commit", "committed"]);
  await service.save({ minSeverity: "critical" }, transaction);
  assert.equal((await repository.load()).details.telegram.token, patch.telegram.token);
  assert.equal(service.settings().telegram.token, "");
});
