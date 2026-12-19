const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { createHash, randomBytes } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { compileFunction } = require("node:vm");
const tx = require("./audit-transaction");
const { actions } = require("./admin-audit");
const { state } = require("./audit-outcome");

const meta = {
  provider: "meta",
  ativo: true,
  remetente: "12345",
  waba_id: "54321",
  template_nome: "teste",
  nome_empresa: "Exemplo",
};
const webhook = {
  provider: "webhook",
  ativo: true,
  url: "https://example.invalid/private",
  headers: [{ key: "Authorization", value: "secret-example" }],
  body_template: "private-template",
};
const qr = { provider: "baileys", ativo: true, mensagem_template: "private-message" };

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.function("SHA2", (text, bits) => createHash("sha256").update(text).digest("hex"));
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE integracoes(id INTEGER PRIMARY KEY,tenant_id INT,nome TEXT,canal TEXT,provedor TEXT,ativo INT);
    CREATE TABLE integracao_whatsapp_oficial(integracao_id INT PRIMARY KEY REFERENCES integracoes(id) ON DELETE CASCADE,
      provider_oficial TEXT,remetente TEXT,credenciais_enc TEXT NOT NULL,waba_id TEXT,template_nome TEXT,template_idioma TEXT,nome_empresa TEXT);
    CREATE TABLE integracao_whatsapp_baileys(integracao_id INT PRIMARY KEY REFERENCES integracoes(id) ON DELETE CASCADE,
      status TEXT,numero_conectado TEXT,nome_perfil TEXT,mensagem_template TEXT);
    CREATE TABLE integracao_webhook(integracao_id INT PRIMARY KEY REFERENCES integracoes(id) ON DELETE CASCADE,
      url TEXT,metodo TEXT,headers_enc TEXT,body_template TEXT,timeout_ms INT DEFAULT 8000);
    CREATE TABLE roteamento(tenant_id INT,integracao_id INT REFERENCES integracoes(id) ON DELETE SET NULL,numero TEXT);
  `);
  const events = [],
    order = [];
  const conn = {
    async beginTransaction() {
      db.exec("BEGIN");
    },
    async commit() {
      db.exec("COMMIT");
      order.push("commit");
    },
    async rollback() {
      db.exec("ROLLBACK");
      order.push("rollback");
    },
    release() {
      order.push("release");
    },
    async query(q, args) {
      let sql = (q.sql || q).trim().replace(/ FOR UPDATE$/, "");
      // Adapt only the MariaDB upsert dialect. The same route executes all queries.
      if (sql.includes("ON DUPLICATE KEY UPDATE")) {
        const [insert, update] = sql.split("ON DUPLICATE KEY UPDATE");
        sql =
          insert +
          " ON CONFLICT(integracao_id) DO UPDATE SET " +
          update.replace(/VALUES\((\w+)\)/g, "excluded.$1");
      }
      const stmt = db.prepare(sql);
      if (sql.startsWith("SELECT")) return [stmt.all(...args)];
      return [{ insertId: stmt.run(...args).lastInsertRowid }];
    },
  };
  const audit = {
    async recordInTransaction(c, e) {
      assert.equal(c, conn);
      assert.ok(actions.has(e.action));
      events.push(e);
      order.push("audit");
    },
    committed() {},
  };
  const baileys = {
    getSessionState: () => null,
    async stopSession() {
      order.push("stop");
    },
  };
  const routes = {};
  const router = Object.fromEntries(
    ["get", "post", "put", "delete"].map((method) => [
      method,
      (path, fn) => {
        routes[method + path] = fn;
      },
    ]),
  );
  // Inject isolated dependencies without importing the VPS pool, session or secrets.
  const crypto = {};
  compileFunction(readFileSync(require.resolve("../utils/crypto.service"), "utf8"), [
    "module",
    "require",
    "process",
  ])(crypto, require, { env: { WHATSAPP_ENCRYPTION_KEY: randomBytes(32).toString("hex") } });
  const dependencies = {
    express: { Router: () => router },
    "../config/db": { getConnection: async () => conn },
    "../providers/baileys": baileys,
    "../utils/crypto.service": crypto.exports,
    "../services/audit-transaction": {
      ...tx,
      commitMutation: (c, req, res, mutation, options) =>
        tx.commitMutation(c, req, res, mutation, { ...options, audit }),
    },
  };
  compileFunction(readFileSync(require.resolve("../routes/integracoes"), "utf8"), [
    "module",
    "require",
  ])({}, (name) => dependencies[name]);
  async function call(method, body, tenantId = 1, authType = "user") {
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
    await routes[method + "/integracoes" + (method === "post" ? "" : "/:id")](
      { params: { id: "1" }, tenantId, authType, userId: "user1", body },
      res,
    );
    return res;
  }
  return { call, db, audit, events, order, baileys };
}

test("Meta token omitted on edit is preserved and never copied to audit", async (t) => {
  const { call, events, db } = fixture(t);
  assert.equal((await call("post", { ...meta, access_token: "private-token" })).code, 201);
  const credential = () =>
    db.prepare("SELECT credenciais_enc FROM integracao_whatsapp_oficial").get().credenciais_enc;
  const first = credential();
  assert.ok(first && !first.includes("private-token"));
  assert.equal((await call("put", meta)).code, 200);
  assert.equal(credential(), first);
  assert.equal(state(events[1], events[1].changes).outcome, "unchanged");
  await call("put", { ...meta, access_token: "replacement-token" });
  assert.notEqual(credential(), first);
  assert.equal(state(events[2], events[2].changes).outcome, "success");
  assert.doesNotMatch(JSON.stringify(events), /private-token|replacement-token|12345|54321/);
});

test("webhook changes are detected without retaining headers, digest, URL or template", async (t) => {
  const { call, events } = fixture(t);
  assert.equal((await call("post", webhook)).code, 201);
  await call("put", webhook);
  assert.equal(state(events[1], events[1].changes).outcome, "unchanged");
  await call("put", { ...webhook, body_template: "another-template" });
  const field = events[2].changes.fields.find((f) => f.key === "configuracao_provedor");
  assert.deepEqual(field, {
    key: "configuracao_provedor",
    before: null,
    after: null,
    protected: true,
    state: "changed",
  });
  assert.doesNotMatch(
    JSON.stringify(events),
    /private|another-template|secret-example|example.invalid/,
  );
});

test("rollback on audit failure preserves the Baileys row and session", async (t) => {
  const { call, audit, db, order } = fixture(t);
  await call("post", qr);
  audit.recordInTransaction = async () => {
    throw Error("audit offline");
  };
  assert.equal((await call("put", webhook)).code, 500);
  assert.equal((await call("delete")).code, 500);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM integracao_whatsapp_baileys").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM integracao_webhook").get().n, 0);
  assert.ok(!order.includes("stop"));
});

test("tenant, role, provider switch and DID constraints are checked before cleanup", async (t) => {
  const { call, db, order } = fixture(t);
  await call("post", qr);
  assert.equal((await call("put", webhook, 2)).code, 404);
  assert.equal((await call("delete", {}, 1, "ramal")).code, 403);
  assert.equal((await call("put", meta)).code, 400);
  db.exec("INSERT INTO roteamento VALUES (1,1,'000')");
  assert.equal((await call("delete")).code, 409);
  assert.ok(!order.includes("stop"));
  db.exec("DELETE FROM roteamento");
  assert.equal((await call("delete")).code, 200);
  assert.deepEqual(order.slice(-4), ["audit", "commit", "release", "stop"]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM integracao_whatsapp_baileys").get().n, 0);
});

test("failed post-commit cleanup is surfaced without undoing provider change", async (t) => {
  const { call, baileys, db, order } = fixture(t);
  await call("post", qr);
  baileys.stopSession = async () => {
    throw Error("offline");
  };
  const res = await call("put", webhook);
  assert.equal(res.code, 200);
  assert.equal(res.data.cleanupPending, true);
  assert.ok(!order.includes("rollback"));
  assert.equal(db.prepare("SELECT provedor FROM integracoes").get().provedor, "webhook");
});
