const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  parseStatus,
  parseOdbc,
  rate,
  numeric,
  createCollector,
  poolMetrics,
} = require("./database");
test("status preserves zero and missing", () => {
  const s = parseStatus([{ Variable_name: "Threads_running", Value: "0" }]);
  assert.equal(s.Threads_running, 0);
  assert.equal(s.Questions, null);
  assert.equal(numeric(""), null);
});
test("rate rejects counter reset and restart", () => {
  const a = { at: 1000, Questions: 100, Uptime: 10 };
  assert.equal(rate(a, { at: 3000, Questions: 120, Uptime: 12 }), 10);
  assert.equal(rate(a, { at: 3000, Questions: 1, Uptime: 12 }), null);
  assert.equal(rate(a, { at: 3000, Questions: 120, Uptime: 1 }), null);
});
test("ODBC parser exposes only allowed fields", () => {
  assert.deepEqual(
    parseOdbc(
      "ODBC DSN Settings\n Name: asterisk\n DSN: asterisk\n Number of active connections: 1 (out of 5)\n Password: secret",
    ),
    [
      {
        name: "asterisk",
        dsn: "asterisk",
        active: 1,
        limit: 5,
        connected: null,
        cached: null,
        cacheTotal: null,
        cacheType: null,
        logging: null,
      },
    ],
  );
  assert.equal(parseOdbc("Permission denied"), null);
});
test("collector caches and tolerates unavailable metrics", async () => {
  let calls = 0;
  const c = createCollector(
    {
      query: async () => {
        calls++;
        throw Error("denied");
      },
    },
    async () => ({ output: "Permission denied" }),
  );
  const a = await c(),
    b = await c();
  assert.equal(a.status, null);
  assert.equal(a.odbc, null);
  assert.equal(a, b);
  assert.equal(calls, 3);
});

test("real ODBC cache format", () => {
  const [r] = parseOdbc(
    "ODBC DSN Settings\n Name: asterisk\n DSN: asterisk\n Number of active connections: 1 (out of 1)\n Cache Type: stack (last release, first re-use)\n Cache Usage: 1 cached out of 1\n Logging: Disabled",
  );
  assert.equal(r.cached, 1);
  assert.equal(r.cacheTotal, 1);
  assert.equal(r.cacheType, "stack");
  assert.equal(r.logging, false);
  assert.equal(r.connected, null);
});
test("pool metrics distinguish absent internals from zero", () => {
  assert.equal(poolMetrics({}).busy, null);
  assert.deepEqual(
    poolMetrics({
      pool: {
        config: { connectionLimit: 10 },
        _allConnections: [1, 2],
        _freeConnections: [1],
        _connectionQueue: [],
      },
    }),
    { limit: 10, total: 2, free: 1, busy: 1, waiting: 0 },
  );
});
test("minute rate and stale gap", () => {
  const a = { at: 1000, Uptime: 10, Slow_queries: 2 };
  assert.equal(rate(a, { at: 31000, Uptime: 40, Slow_queries: 3 }, "Slow_queries", 60000), 2);
  assert.equal(rate(a, { at: 101000, Uptime: 110, Slow_queries: 3 }, "Slow_queries", 60000), null);
});
