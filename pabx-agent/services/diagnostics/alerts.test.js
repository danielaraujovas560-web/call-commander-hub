const test = require("node:test"),
  assert = require("node:assert/strict");
const { createEngine, observations, createMonitor } = require("./alerts");
const row = (at, value) => ({ key: "cpu", label: "CPU", at, value, warning: 80, critical: 95 });
test("distinct samples confirm and recover", () => {
  const e = createEngine();
  for (const at of [1, 1, 2]) e.ingest([row(at, 90)], at);
  assert.equal(e.snapshot().activeCount, 0);
  e.ingest([row(3, 90)], 3);
  assert.equal(e.snapshot().activeCount, 1);
  for (const at of [4, 5, 6]) e.ingest([row(at, 10)], at);
  assert.equal(e.snapshot().activeCount, 0);
  assert.equal(e.snapshot().history.length, 1);
});
test("unknown does not resolve and resets confirmation", () => {
  const e = createEngine();
  for (const at of [1, 2, 3]) e.ingest([row(at, 99)], at);
  e.ingest([row(4, 0)], 4);
  e.ingest([row(5, null)], 5);
  for (const at of [6, 7]) e.ingest([row(at, 0)], at);
  assert.equal(e.snapshot().activeCount, 1);
  e.ingest([row(8, 0)], 8);
  assert.equal(e.snapshot().activeCount, 0);
});
test("stale gaps break consecutive samples", () => {
  const e = createEngine({ maxGap: 10 });
  for (const at of [1, 2, 20]) e.ingest([row(at, 90)], at);
  assert.equal(e.snapshot().activeCount, 0);
});
test("memory available and missing metrics", () => {
  const rows = observations({
    sampledAt: new Date(1000).toISOString(),
    system: { memoryTotalBytes: 100 },
    infrastructure: { memory: { available: 70 } },
  });
  assert.equal(rows.find((r) => r.key === "ram").value, 30);
  assert.equal(rows.find((r) => r.key === "db.connections").value, null);
});
test("cached trunk timestamps are preserved", () => {
  const rows = observations({
    sampledAt: new Date(1000).toISOString(),
    trunks: {
      status: "online",
      rows: [{ endpoint: "t", monitor: { history: [{ at: 500, state: "up", latencyMs: 20 }] } }],
    },
  });
  assert.equal(rows.find((r) => r.key === "trunk:t").at, 500);
});
test("monitor is opt-in", () => {
  const m = createMonitor(async () => ({}));
  assert.equal(m.snapshot().enabled, false);
  m.start();
  assert.equal(m.snapshot().enabled, true);
  m.stop();
  assert.equal(m.snapshot().enabled, false);
});

test("Policy overrides limit, resets the old streak and enforces recovery hysteresis", () => {
  const { defaults, validate } = require("./alert-policy");
  const engine = createEngine();
  const policy = defaults();
  policy.confirmSamples = 2;
  policy.recoverySamples = 2;
  policy.thresholds.cpu = { warning: 70, critical: 90, margin: 5 };
  validate(policy);
  const ingest = (at, cpuPercent) =>
    engine.ingest(
      observations(
        {
          sampledAt: new Date(at).toISOString(),
          system: { cpuPercent },
        },
        policy,
      ),
      at,
    );
  ingest(1000, 85);
  policy.thresholds.cpu.warning = 75;
  ingest(2000, 85);
  assert.equal(engine.snapshot().activeCount, 0);
  ingest(3000, 85);
  assert.equal(engine.snapshot().active[0].threshold, 75);
  ingest(4000, 72);
  ingest(5000, 72);
  assert.equal(engine.snapshot().activeCount, 1);
  ingest(6000, 69);
  ingest(7000, 69);
  assert.equal(engine.snapshot().activeCount, 0);
});

test("Policy persistence isolates DEV and rolls back if audit staging fails", async (t) => {
  const { DatabaseSync } = require("node:sqlite");
  const { createPolicyRepository, defaults, auditProjection } = require("./alert-policy");
  const { compare, cleanFieldChanges } = require("../audit-snapshots");
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    "CREATE TABLE config_geral(chave TEXT UNIQUE,valor TEXT,tipo TEXT,descricao TEXT); CREATE TABLE audit_stub(value TEXT)",
  );
  const conn = {
    async query(sql, params) {
      if (sql.startsWith("SELECT"))
        return [db.prepare(sql.replace(/ FOR UPDATE$/, "")).all(...params)];
      const query = sql.replace(
        "ON DUPLICATE KEY UPDATE valor=VALUES(valor)",
        "ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor",
      );
      return [db.prepare(query).run(...params)];
    },
    async beginTransaction() {
      db.exec("BEGIN");
    },
    async commit() {
      db.exec("COMMIT");
    },
    async rollback() {
      db.exec("ROLLBACK");
    },
    release() {},
  };
  const pool = { query: conn.query, getConnection: async () => conn };
  const dev = createPolicyRepository(pool, { dev: true }),
    prod = createPolicyRepository(pool, { dev: false });
  const input = defaults();
  input.thresholds.cpu.warning = 76;
  await assert.rejects(
    dev.save(input, async () => {
      throw Error("audit unavailable");
    }),
    /audit unavailable/,
  );
  assert.equal((await dev.load()).thresholds.cpu.warning, 80);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM config_geral").get().n, 0);
  await dev.save(input, async (c, before, after) => {
    assert.equal(c, conn);
    const changes = cleanFieldChanges(
      compare(auditProjection(before), auditProjection(after), { mode: "transactional" }),
    );
    assert.deepEqual(
      changes.fields.filter((x) => x.state === "changed").map((x) => [x.key, x.before, x.after]),
      [["alertPolicy.cpu.warning", 80, 76]],
    );
    db.prepare("INSERT INTO audit_stub VALUES (?)").run(JSON.stringify(changes));
  });
  assert.equal((await dev.load()).thresholds.cpu.warning, 76);
  assert.equal((await prod.load()).thresholds.cpu.warning, 80);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_stub").get().n, 1);
  for (const patch of [{ warning: 95 }, { critical: 101 }, { margin: 99 }, { warning: "76" }]) {
    const invalid = defaults();
    Object.assign(invalid.thresholds.cpu, patch);
    await assert.rejects(
      dev.save(invalid, () => assert.fail()),
      (error) => error.status === 400,
    );
  }
});
