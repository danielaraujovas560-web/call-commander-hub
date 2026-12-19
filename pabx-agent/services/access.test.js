const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { compileFunction } = require("node:vm");
const { EventEmitter } = require("node:events");
const { openState, fingerprint } = require("./session-state");
const { authorize, identity, softphoneRoute } = require("./access");
const { issueSession } = require("./ramal-session");
const { allowed } = require("./ws-access");

function fixture(t) {
  const db = new (require("node:sqlite").DatabaseSync)(":memory:");
  db.exec(`CREATE TABLE profiles(id); CREATE TABLE user_roles(user_id,role);
    CREATE TABLE tenants_link(user_id,tenant_id INTEGER);
    INSERT INTO profiles VALUES ('u'); INSERT INTO user_roles VALUES ('u','admin');
    INSERT INTO tenants_link VALUES ('u',8);
    CREATE TABLE ramais(tenant_id INTEGER,endpoint_id);
    INSERT INTO ramais VALUES(8,'r');
    CREATE TABLE ramal_sessions(id INTEGER PRIMARY KEY,tenant_id INTEGER,endpoint_id,refresh_token_hash,expires_at,revoked_at,last_used_at);
    INSERT INTO ramal_sessions VALUES(1,8,'r-web','old',9999999999,NULL,NULL);`);
  db.function("NOW", () => Math.floor(Date.now() / 1000));
  const pool = {
    query: async (sql, args) => {
      const stmt = db.prepare(sql.replace("DATE_ADD(NOW(), INTERVAL 8 HOUR)", "(NOW()+28800)"));
      if (/^SELECT/.test(sql)) return [stmt.all(...args)];
      const result = stmt.run(...args);
      return [{ affectedRows: result.changes, insertId: result.lastInsertRowid }];
    },
  };
  pool.getConnection = async () => ({
    query: pool.query,
    beginTransaction: () => db.exec("BEGIN"),
    rollback: async () => db.exec("ROLLBACK"),
    commit: () => db.exec("COMMIT"),
    release() {},
  });
  const store = openState(":memory:");
  t.after(() => {
    db.close();
    store.close();
  });
  return { pool, store, db };
}
const key = fingerprint("synthetic"),
  exp = Math.floor(Date.now() / 1000) + 600;
const user = { type: "user", sub: "u", role: "admin", exp };
const ramal = { type: "ramal", sub: "r", endpoint_id: "r", tenant_id: 8, sid: "1", exp };

test("Role demotion, unlink and profile removal affect existing sessions and monitors", async (t) => {
  const { pool, store, db } = fixture(t);
  const ws = { sub: "u", role: "admin", tenant_id: 8, key, accessExp: exp };
  assert.equal((await authorize(pool, user, key, store)).role, "admin");
  assert.equal((await authorize(pool, { ...user, role: "cliente" }, key, store)).role, "cliente");
  db.exec("UPDATE user_roles SET role='cliente'");
  assert.equal((await authorize(pool, user, key, store)).role, "cliente");
  assert.equal(await allowed(ws, pool, store), true);
  assert.equal(await allowed({ ...ws, tenant_id: 9 }, pool, store), false);
  db.exec("DELETE FROM tenants_link");
  assert.equal(await allowed(ws, pool, store), false);
  db.exec("DELETE FROM profiles");
  assert.equal(await authorize(pool, user, key, store), null);
});

test("Session revocations and spent nonces survive reopening the isolated database", async (t) => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "agent-session-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "test.sqlite");
  const { pool } = fixture(t);
  let store = openState(file);
  assert.ok(store.consume("request:one", exp));
  assert.ok(store.consume("logout:" + key, exp));
  store.close();
  store = openState(file);
  t.after(() => store.close());
  assert.equal(store.consume("request:one", exp), false);
  assert.equal(await authorize(pool, user, key, store), null);
  assert.ok(await authorize(pool, user, fingerprint("other"), store));
});

test("HTTP identities are typed, expiring and constrained to the correct route family", () => {
  for (const p of [
    { ...user, type: "ramal_ws" },
    { ...user, exp: undefined },
    { ...user, exp: 1 },
    { ...ramal, role: "admin" },
    { ...ramal, sub: "other" },
    { ...ramal, tenant_id: 0 },
  ])
    assert.equal(identity(p), null);
  assert.equal(softphoneRoute("GET", "/conferencias-agenda"), true);
  assert.equal(softphoneRoute("POST", "/conferencias-softphone/convidar"), true);
  assert.equal(softphoneRoute("GET", "/conferencias-softphone/salas/6/participantes"), true);
  assert.equal(softphoneRoute("POST", "/conferencias-softphone/salas/6/participantes"), false);
  assert.equal(softphoneRoute("GET", "/conferencias-softphone/salas/0/participantes"), false);
  assert.equal(softphoneRoute("GET", "/conferencias-softphone/salas/6/participantes/extra"), false);
  assert.equal(softphoneRoute("GET", "/clientes"), false);
  assert.equal(softphoneRoute("POST", "/ramais"), false);
});

test("Refresh rotation rolls back issuance failure, accepts a single winner and revokes previous JWT", async (t) => {
  const { pool, store } = fixture(t);
  const previous = { id: 1, hash: "old" };
  assert.ok(await authorize(pool, ramal, key, store));
  await assert.rejects(
    issueSession(pool, ramal, "next", previous, () => {
      throw Error("issue");
    }),
    /issue/,
  );
  assert.ok(await authorize(pool, ramal, key, store));
  const sid = await issueSession(pool, ramal, "next", previous, (_, id) => id);
  assert.equal(await issueSession(pool, ramal, "duplicate", previous, () => true), null);
  assert.equal(await authorize(pool, ramal, key, store), null);
  assert.ok(await authorize(pool, { ...ramal, sid }, key, store));
  assert.equal(await authorize(pool, { ...ramal, sid, tenant_id: 9 }, key, store), null);
});

function loadModule(id, injected) {
  const filename = require.resolve(id);
  const mod = {};
  const load = require("node:module").createRequire(filename);
  compileFunction(fs.readFileSync(filename, "utf8"), ["require", "module"])(
    (key) => injected[key] ?? load(key),
    mod,
  );
  return mod.exports;
}

test("Tenant resolution requires a verified role, consistent hints and current membership", async (t) => {
  const { pool } = fixture(t);
  const tenant = loadModule("../utils/tenant", { "../config/db": pool });
  const resolve = loadModule("../middleware/auth-middle", { "../utils/tenant": tenant });
  const req = {
    path: "/ramais",
    authType: "user",
    userId: "u",
    role: "cliente",
    headers: { "x-tenant-id": "8" },
  };
  const check = async (patch) => {
    const request = { ...req, ...patch };
    let result;
    await resolve(
      request,
      {
        status(code) {
          result = code;
          return this;
        },
        json() {},
      },
      () => {
        result = request.tenantId;
      },
    );
    return result;
  };
  assert.equal(await check({}), 401);
  req.roleVerified = true;
  assert.equal(await check({}), 8);
  assert.equal(await check({ body: { tenant_id: 9 } }), 403);
  assert.equal(await check({ headers: { "x-tenant-id": "9" } }), 403);
  assert.equal(await check({ authType: "ramal", ramalTenantId: 9 }), 403);
});

test("Real signed WebSocket tickets are single use and never authorize HTTP", async (t) => {
  try {
    require.resolve("jsonwebtoken");
  } catch {
    return t.skip("Agent dependency required");
  }
  const { pool, store } = fixture(t);
  const service = loadModule("./ws-access", {
    "../config/db": pool,
    "./session-state": { state: () => store },
  });
  const secret = require("node:crypto").randomBytes(32);
  const req = {
    authType: "user",
    userId: "u",
    role: "admin",
    tenantId: 8,
    sessionKey: key,
    accessExpiry: exp,
  };
  const ticket = service.issueTicket(req, secret);
  const ws = Object.assign(new EventEmitter(), {
    readyState: 1,
    close() {
      this.emit("close");
    },
    terminate() {
      this.close();
    },
  });
  t.after(() => ws.close());
  const connect = () => service.authenticate(ws, { url: "/ws/ramais?ticket=" + ticket }, secret);
  const claims = await connect();
  assert.ok(claims);
  assert.equal(identity(claims), null);
  assert.equal(await connect(), null);
});

test("HTTP agent checks live authority before admin routes, rejects wrong token type and revoked session", async (t) => {
  let jwt;
  try {
    jwt = require("jsonwebtoken");
  } catch {
    return t.skip("Agent dependency required");
  }
  const { pool, store, db } = fixture(t);
  const secret = require("node:crypto").randomBytes(32);
  const access = loadModule("./access", { "./session-state": { state: () => store } });
  const injected = {
    "../config/db": pool,
    "../services/access": access,
    jsonwebtoken: { verify: (token, _, options) => jwt.verify(token, secret, options) },
  };
  const guard = loadModule("../middleware/jwt", injected);
  const { requireAdmin } = loadModule("../middleware/admin", injected);
  const check = async (token) => {
    const req = {
      headers: { authorization: "Bearer " + token },
      method: "GET",
      path: "/admin/users",
    };
    const res = {
      status(code) {
        this.code = code;
        return this;
      },
      json() {},
    };
    await guard(req, res, () =>
      requireAdmin(req, res, () => {
        res.code = 200;
      }),
    );
    return res.code;
  };
  const token = jwt.sign(user, secret);
  assert.equal(await check(token), 200);
  assert.equal(await check(jwt.sign({ ...user, type: "ramal_ws" }, secret)), 401);
  assert.equal(await check(jwt.sign(ramal, secret)), 403);
  db.exec("UPDATE user_roles SET role='cliente'");
  assert.equal(await check(token), 403);
  store.consume("logout:" + fingerprint(token), exp);
  assert.equal(await check(token), 401);
});
