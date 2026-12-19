const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { compileFunction } = require("node:vm");
const { auditMiddleware, match } = require("../middleware/admin-audit");
const { normalize } = require("./admin-audit");

function load(id, mocks) {
  const path = require.resolve(id);
  const real = createRequire(path);
  const module = {};
  compileFunction(readFileSync(path, "utf8"), ["module", "require"])(
    module,
    (key) => mocks[key] ?? real(key),
  );
  return module.exports;
}

function response() {
  return Object.assign(new EventEmitter(), {
    locals: {},
    statusCode: 200,
    set() {
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      this.end();
      return this;
    },
    write() {
      return true;
    },
    end() {
      this.writableFinished = true;
      this.emit("finish");
    },
  });
}

test("CDR CSV records the authorized tenant and report type on finish, excluding progress polling", async () => {
  let handler;
  const pool = {
    query: async (sql) => {
      if (sql.includes("FROM config_geral")) return [[{ valor: "true" }]];
      return sql.startsWith("SELECT COUNT") ? [[{ total: 0 }]] : [[]];
    },
  };
  const register = load("../utils/cdr-export", {
    exceljs: {},
    "../config/db": pool,
    "./tenant": { getTenant: (req) => req.tenantId },
    "./cdr-query": { construirFiltros: () => ({ where: "tenant_id=?", vals: [7] }) },
  });
  const path = "/cdr/exportar/:tipo";
  register(
    {
      get(route, callback) {
        if (route === path) handler = callback;
      },
    },
    path,
    {
      fila: {
        select: "id",
        table: "fixture",
        order: "created_at",
        columns: [{ key: "id", header: "ID" }],
      },
    },
  );
  const events = [];
  const run = auditMiddleware({ record: async (event) => events.push(normalize(event)) }, { pool });
  const req = {
    method: "GET",
    path: "/cdr/exportar/fila",
    authType: "user",
    userId: "u",
    role: "cliente",
    tenantId: 7,
    headers: {},
    params: { tipo: "fila" },
    query: { formato: "csv", from: "2026-12-14", to: "2026-12-14", extra: "private-fixture" },
  };
  const res = response();
  let pending;
  run(req, res, () => {
    pending = handler(req, res);
  });
  await pending;
  assert.equal(events.length, 1);
  assert.equal(events[0].action, "cdr.export");
  assert.equal(events[0].resourceId, "fila.csv");
  assert.equal(events[0].tenantId, 7);
  assert.equal(events[0].outcome, "success");
  assert.doesNotMatch(JSON.stringify(events), /private-fixture/);
  assert.equal(match("GET", "/cdr/exportar/progresso/fixture"), null);
});

test("Disabled, absent or unreadable CDR module blocks both formats before reading reports", async () => {
  let handler, config, queries;
  const pool = {
    async query(sql, args) {
      queries++;
      assert.match(sql, /SELECT valor FROM config_geral/);
      assert.deepEqual(args, ["modulos.cdr_csv"]);
      if (config === null) throw Error("fixture database offline");
      return [config];
    },
  };
  const register = load("../utils/cdr-export", {
    exceljs: {},
    "../config/db": pool,
    "./tenant": { getTenant: (req) => req.tenantId },
    "./cdr-query": { construirFiltros: () => assert.fail("report access before permission check") },
  });
  const path = "/cdr/exportar/:tipo";
  register(
    {
      get(route, callback) {
        if (route === path) handler = callback;
      },
    },
    path,
    { geral: {} },
  );
  for (const formato of ["csv", "xlsx"]) {
    for (const [rows, status] of [
      [[], 403],
      [[{ valor: "false" }], 403],
      [[{ valor: "true" }, { valor: "false" }], 403],
      [null, 503],
    ]) {
      config = rows;
      queries = 0;
      const res = response();
      await handler(
        {
          params: { tipo: "geral" },
          tenantId: 7,
          query: { from: "2026-12-15", to: "2026-12-15", formato },
        },
        res,
      );
      assert.equal(res.statusCode, status);
      assert.equal(queries, 1);
      assert.equal(res.locals.adminAudit.resourceId, `geral.${formato}`);
    }
  }
});

test("Audit download waits for its event and skips duplicate recording on finish", async () => {
  const events = [];
  let handler;
  let written = true;
  let release;
  const audit = {
    record: async (event) => {
      events.push(normalize(event));
      if (event.status === 200 && release === undefined)
        await new Promise((resolve) => {
          release = resolve;
        });
      return written;
    },
  };
  const mocks = {
    express: {
      Router: () => ({
        get(path, ...handlers) {
          if (path === "/admin/audit/export") handler = handlers.at(-1);
        },
        put() {},
      }),
    },
    "../middleware/admin": { requireAdmin() {} },
    "../services/admin-audit-instance": audit,
    "../services/audit-retention-instance": {},
    "../services/audit-export": { exportAudit: async () => ({ count: 1 }) },
  };
  load("../routes/admin-audit", mocks);
  const req = {
    authType: "user",
    userId: "u",
    role: "admin",
    method: "GET",
    path: "/admin/audit/export",
    headers: {},
    query: { format: "xlsx", tenant: "7" },
  };
  let pending;
  const res = response(),
    middleware = auditMiddleware(audit, { pool: {} });
  middleware(req, res, () => {
    pending = handler(req, res);
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(res.body, undefined);
  release();
  await pending;
  assert.equal(res.body.count, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].resourceId, "auditoria.xlsx");
  assert.equal(events[0].tenantId, null);
  written = false;
  const failed = response();
  await handler(req, failed);
  assert.equal(failed.statusCode, 503);
  assert.equal(failed.body.count, undefined);
});
