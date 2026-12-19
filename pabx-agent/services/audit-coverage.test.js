// Exercise real Express handlers against isolated SQLite. No network, system commands or VPS data.
const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { compileFunction } = require("node:vm");
const { readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { normalize } = require("./admin-audit");
const { specFor } = require("./audit-snapshots");

function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.function("SHA2", (v, bits) =>
    v == null ? null : createHash("sha256").update(v).digest("hex"),
  );
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE profiles(id TEXT PRIMARY KEY,nome,email,senha_hash);
    CREATE TABLE user_roles(id,user_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,role);
    CREATE TABLE tenants_link(id,user_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,tenant_id INT,label,is_default,UNIQUE(user_id,tenant_id));
    CREATE TABLE tenants(id INTEGER PRIMARY KEY,nome);
    CREATE TABLE clientes(id TEXT PRIMARY KEY,tenant_id INT UNIQUE,cnpj,razao_social,email,login,quantidade_ramais,quantidade_filas,quantidade_uras,ativo);
    CREATE TABLE regras_troncos(id INTEGER PRIMARY KEY,tenant_id INT,tronco_identifier,nome,tipo,tipo_ligacao,codigo_csp,expressao,expressao_transformada,prioridade);
    CREATE TABLE pesquisa_satisfacao(id INTEGER PRIMARY KEY,tenant_id INT,nome_pesquisa,quantidade_op,ativo);
    CREATE TABLE pesquisa_perguntas(id INTEGER PRIMARY KEY,id_pesquisa INT,ordem,audio,max_digit);
    CREATE TABLE audios(audio_identifier TEXT PRIMARY KEY,tenant_id INT,display_name,tipo,moh_name);
    CREATE TABLE musiconhold(tenant_id INT,name,mode,directory);
    CREATE TABLE firewall_ips(id INTEGER PRIMARY KEY,ip UNIQUE,tipo,motivo,expires_at,ativo,origem);
    CREATE TABLE roteamento(tenant_id INT,tipo_destino,destino);
    CREATE TABLE regra_horario(tenant_id INT,acao_dentro,acao_fora,destino_dentro,destino_fora);
    CREATE TABLE ia(id INTEGER PRIMARY KEY,tenant_id INT);
    CREATE TABLE filas_agentes(tenant_id TEXT,queue,interface);
    CREATE TABLE ramais_grupo_horario(tenant_id INT,ramal);
    CREATE TABLE ps_auths(id,username,password);
    CREATE TABLE ps_aors(id,contact);
    CREATE TABLE ps_endpoint_id_ips(id,endpoint,match);
    CREATE TABLE ps_registrations(id,client_uri,server_uri,outbound_auth,contact_user);
    CREATE TABLE ps_endpoints(id,transport,aors,auth,context,call_group,pickup_group,webrtc,media_encryption,dtls_auto_generate_cert,ice_support,use_avpf,rtcp_mux,from_domain);
    CREATE TABLE ura_opcoes(ura_identifier);
    CREATE TABLE regra_horario_ramais(tenant_id INT);
    CREATE TABLE blacklist(tenant_id INT);
    CREATE TABLE cdr_pesquisa(pesquisa_id INT);
    CREATE TABLE cdr_geral(tenant_id INT);
    CREATE TABLE cdr_fila(tenant_id INT);
    CREATE TABLE cdr_ura(tenant_id INT);
    CREATE TABLE cdr_cidades_entrada(tenant_id INT);
    CREATE TABLE cdr_cidades_saida(tenant_id INT);
    CREATE TABLE audit_events(event TEXT);
    INSERT INTO tenants VALUES (1,'Um'),(2,'Dois');
    INSERT INTO audios VALUES ('a1',1,'A','normal',null),('a2',1,'B','normal',null),('a3',2,'C','normal',null);
  `);
  for (const spec of ["extensions", "trunks", "ivrs", "queues"]
    .map((n) => specFor(n + ".create"))
    .concat(specFor("queues.create").extra)) {
    const fields = new Set([
      spec.id,
      ...spec.fields.split(" "),
      ...(spec.secret || "").split(" ").filter(Boolean),
    ]);
    if (spec.table === "troncos") fields.add("status");
    db.exec(
      "CREATE TABLE " +
        spec.table +
        "(tenant_id " +
        (spec.table.startsWith("fila") || spec.table === "queues" ? "TEXT" : "INT") +
        "," +
        [...fields].map((f) => '"' + f + '" TEXT').join(",") +
        ")",
    );
  }
  db.exec("INSERT INTO troncos(tenant_id,tronco_pjsip) VALUES ('1','t1'),('2','t2')");
  const log = [],
    files = new Set();
  const query = async (q, params = []) => {
    let sql = (q.sql || q)
      .trim()
      .replace(/ FOR UPDATE/g, "")
      .replace("INSERT IGNORE", "INSERT OR IGNORE")
      .replace(
        /ON DUPLICATE KEY UPDATE nome = VALUES\(nome\)/,
        "ON CONFLICT(id) DO UPDATE SET nome=excluded.nome",
      );
    for (const arg of params)
      if (Array.isArray(arg))
        sql = sql.replace("IN (?)", "IN (" + arg.map(() => "?").join(",") + ")");
    const stmt = db.prepare(sql),
      args = params.flat().map((a) => (a == null ? null : typeof a === "boolean" ? Number(a) : a));
    if (sql.startsWith("SELECT")) return [stmt.all(...args)];
    const result = stmt.run(...args);
    return [{ insertId: result.lastInsertRowid, affectedRows: result.changes }];
  };
  const conn = {
    query,
    beginTransaction: async () => db.exec("BEGIN"),
    commit: async () => {
      db.exec("COMMIT");
      log.push("commit");
    },
    rollback: async () => {
      db.exec("ROLLBACK");
      log.push("rollback");
    },
    release() {
      log.push("release");
    },
  };
  const audit = {
    failAt: 0,
    count: 0,
    committed() {},
    async recordInTransaction(c, e) {
      assert.equal(c, conn);
      if (++audit.count === audit.failAt) throw Error("audit unavailable");
      db.prepare("INSERT INTO audit_events VALUES (?)").run(JSON.stringify(normalize(e)));
    },
    async record(e) {
      log.push(normalize(e).outcome);
      return true;
    },
  };
  const events = () =>
    db
      .prepare("SELECT event FROM audit_events")
      .all()
      .map((r) => JSON.parse(r.event));
  const endpoints = {};
  const router = Object.fromEntries(
    ["get", "post", "put", "delete"].map((m) => [
      m,
      (path, ...handlers) => {
        endpoints[m + path] = handlers;
      },
    ]),
  );
  const reload = async () => log.push("reload");
  const fw = {
    bloquearIp: async (ip) => log.push("block " + ip),
    liberarIp: async (ip) => {
      log.push(ip);
      if (fw.fail) throw Error("offline");
    },
  };
  const deps = {
    "../config/db": { getConnection: async () => conn, query },
    "../middleware/admin": {
      requireAdmin: (req, res, next) => (req.role === "admin" ? next() : res.status(403).json({})),
    },
    "../firewall": fw,
    "../ami": { queueRefresh: reload, amiCommand: reload },
    "../utils/ami-commands": { amiPjsipReload: reload, amiQueueReloadParameters: reload },
    "../utils/queue-restore": { restoreQueueMembers: reload },
    "../utils/tenant": {},
    "../utils/gen-password": () => "testonly",
    "./admin-audit-instance": audit,
    express: { Router: () => router },
    bcryptjs: { hash: async () => "testhash" },
    "fs/promises": {
      mkdir: async () => {},
      access: async () => {
        throw Object.assign(Error(), { code: "ENOENT" });
      },
      writeFile: async (path) => files.add(path),
      link: async (_, path) => files.add(path),
      rm: async (path) => files.delete(path),
      rmdir: async () => {},
    },
    child_process: { execFile: (bin, args, cb) => cb(null, {}) },
  };
  function load(path) {
    const module = {};
    compileFunction(readFileSync(require.resolve(path), "utf8"), ["module", "require", "process"])(
      module,
      (name) => {
        if (Object.hasOwn(deps, name)) return deps[name];
        if (
          [
            "crypto",
            "node:net",
            "path",
            "util",
            "./audit-origin",
            "./audit-snapshots",
            "../utils/slug",
            "../utils/regras-dialplan",
          ].includes(name)
        )
          return require(name);
        throw Error("Unexpected dependency: " + name);
      },
      { env: { SOUNDS_BASE: "/fake", MOH_BASE: "/fake-moh" } },
    );
    return module.exports;
  }
  deps["./audit-transaction"] = deps["../services/audit-transaction"] = load("./audit-transaction");
  deps["../services/audited-write"] = load("./audited-write");
  for (const name of [
    "regras",
    "pesquisa-satisfacao",
    "ramal",
    "tronco",
    "fila",
    "ura",
    "tenant",
    "clientes",
    "admin-tenants",
    "admin-users",
    "firewall",
    "audios",
  ])
    load("../routes/" + name);
  async function call(key, body = {}, params = {}, overrides = {}) {
    const req = {
      authType: "user",
      userId: "admin1",
      role: "admin",
      tenantId: 1,
      body,
      params,
      ...overrides,
    };
    const res = {
      locals: {},
      code: 200,
      status(n) {
        this.code = n;
        return this;
      },
      json(data) {
        this.data = data;
        return this;
      },
    };
    const handlers = [...endpoints[key]];
    const next = () => handlers.shift()(req, res, next);
    await next();
    if (res.code < 300 && !key.startsWith("get"))
      assert.equal(res.locals.adminAudit?.auditCommitted, true, key);
    return res;
  }
  return { call, db, events, log, audit, files, fw };
}

test("rules reject foreign trunk and record one event per preset in one commit", async (t) => {
  const { call, events, log } = setup(t);
  const body = { tipo: "STFC", tronco_identifier: "t1" };
  assert.equal(
    (await call("post/regras/predefinidas", { ...body, tronco_identifier: "t2" })).code,
    404,
  );
  const res = await call("post/regras/predefinidas", body);
  assert.equal(res.code, 201);
  assert.equal(events().length, res.data.total);
  assert.ok(events().every((e) => e.action === "rules.predefined" && e.status === 201));
  assert.equal(log.filter((e) => e === "commit").length, 1);
  assert.equal((await call("post/regras/predefinidas", body)).code, 409);
  assert.equal(
    (
      await call("post/regras", {
        ...body,
        regra_nome: "Outra",
        tipo_ligacao: "movel",
        expressao: "x",
        expressao_transformada: "y",
        prioridade: 1,
      })
    ).code,
    200,
  );
  assert.equal(events().at(-1).action, "rules.create");
});

test("failure on the second preset rolls back the entire batch including audit", async (t) => {
  const { call, db, events, audit } = setup(t);
  audit.failAt = 2;
  assert.equal(
    (await call("post/regras/predefinidas", { tipo: "STFC", tronco_identifier: "t1" })).code,
    500,
  );
  assert.equal(db.prepare("SELECT COUNT(*) n FROM regras_troncos").get().n, 0);
  assert.deepEqual(events(), []);
});

test("survey checks question ownership before replacing and detects equal-count swaps", async (t) => {
  const { call, db, events } = setup(t);
  const survey = (audio, id) => ({
    nome_pesquisa: "A",
    quantidade_op: 1,
    perguntas: [{ id, audio, ordem: 1, max_digit: 1 }],
  });
  assert.equal((await call("post/pesquisa-satisfacao", survey("a1"))).code, 200);
  const update = (audio, id) => call("put/pesquisa-satisfacao/:id", survey(audio, id), { id: "1" });
  assert.equal((await update("a1", 99)).code, 400);
  assert.equal((await update("a3", 1)).code, 400);
  assert.equal(db.prepare("SELECT audio FROM pesquisa_perguntas").get().audio, "a1");
  assert.equal((await update("a2", 1)).code, 200);
  assert.equal(events().at(-1).outcome, "success");
  assert.equal(
    events()
      .at(-1)
      .changes.fields.find((f) => f.key === "perguntas").protected,
    true,
  );
  assert.equal((await update("a2", 1)).code, 200);
  assert.equal(events().at(-1).outcome, "unchanged");
  assert.equal(
    (await call("delete/audios/:audio_identifier", {}, { audio_identifier: "a2" })).code,
    409,
  );
});

test("profile, links, default change, tenant upsert and delete are audited", async (t) => {
  const { call, events, db } = setup(t);
  await call("post/tenants", { id: 3, nome: "Novo" });
  await call("post/tenants", { id: 3, nome: "Novo" });
  assert.equal(events().at(-1).outcome, "unchanged");
  const user = await call("post/admin/users", {
    nome: "Ana",
    email: "example@test.invalid",
    password: "private-password",
    tenant_id: 1,
  });
  const link = { user_id: user.data.id, tenant_id: 2, is_default: true, label: "private-label" };
  assert.equal((await call("post/admin/tenant-links", link)).code, 200);
  assert.equal(events().at(-1).tenantId, 2);
  assert.equal(
    db.prepare("SELECT is_default FROM tenants_link WHERE tenant_id=1").get().is_default,
    0,
  );
  assert.equal((await call("delete/admin/tenant-links", link)).code, 200);
  assert.equal((await call("delete/admin/tenant-links", link)).code, 404);
  assert.equal((await call("post/admin/users/:id/delete", {}, { id: "ADMIN1" })).code, 400);
  assert.equal((await call("post/admin/users/:id/delete", {}, { id: user.data.id })).code, 200);
  assert.equal(events().at(-1).action, "users.delete");
  assert.doesNotMatch(
    JSON.stringify(events()),
    /private-label|testhash|private-password|example@test/,
  );
});

test("firewall requires admin, trusts stored IP and reports post-commit failure", async (t) => {
  const { call, log, fw, events } = setup(t);
  const data = { ip: "192.0.2.5", tipo: "BLACKLIST" };
  assert.equal((await call("post/firewall", data, {}, { role: "cliente" })).code, 403);
  assert.equal((await call("post/firewall", data, {}, { authType: "ramal" })).code, 403);
  assert.equal((await call("post/firewall", data)).code, 200);
  assert.deepEqual(log.slice(0, 3), ["commit", "release", "block 192.0.2.5"]);
  fw.fail = true;
  const res = await call("delete/firewall/:id", { ip: "192.0.2.7" }, { id: "1" });
  assert.equal(res.data.applicationPending, true);
  assert.deepEqual(log.slice(-2), ["192.0.2.5", "unverified"]);
  assert.equal(events().at(-1).action, "firewall.delete");
});

test("audio rollback cleans upload, failed deletion keeps file, rename and cleanup are audited", async (t) => {
  const { call, files, db, audit } = setup(t);
  const upload = () =>
    call(
      "post/audios/:tipo",
      { display_name: "Music", extensao: "mp3", conteudo_base64: "YQ==" },
      { tipo: "musica_espera" },
    );
  audit.failAt = 1;
  assert.equal((await upload()).code, 500);
  assert.equal(files.size, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM musiconhold").get().n, 0);
  const params = { audio_identifier: (await upload()).data.audio_identifier };
  assert.equal(
    (await call("put/audios/:audio_identifier", { display_name: "New" }, params)).code,
    200,
  );
  audit.failAt = audit.count + 1;
  assert.equal((await call("delete/audios/:audio_identifier", {}, params)).code, 500);
  assert.equal(files.size, 1);
  assert.equal((await call("delete/audios/:audio_identifier", {}, params)).code, 200);
  assert.equal(files.size, 0);
});

for (const [path, body, action] of [
  [
    "ramais",
    { ramal: "100", ddd: "11", tronco: "t1", senha: "private-secret" },
    "extensions.create",
  ],
  [
    "troncos",
    { nome: "Teste", tipo: "STFC", ip: "192.0.2.4", registrar: true, senha: "private-secret" },
    "trunks.create",
  ],
  ["filas", { display_name: "Sales", musiconhold: "default" }, "queues.create"],
  [
    "uras",
    { nome: "Teste", tipo: "Normal", audio: "a1", max_digits: 1, tentativas: 1, timeout: 5 },
    "ivrs.create",
  ],
  [
    "clientes",
    { cnpj: "123", tenant_id: 5, razao_social: "Cinco", email: "example@test.invalid" },
    "clients.create",
  ],
])
  test(path + " rolls back on audit failure and commits before external calls", async (t) => {
    const { call, db, audit, log, events } = setup(t);
    audit.failAt = 1;
    assert.equal((await call("post/" + path, body)).code, 500);
    assert.equal(log.includes("reload"), false);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM ps_endpoints").get().n, 0);
    assert.equal((await call("post/" + path, body)).code, 200);
    assert.equal(events()[0].action, action);
    assert.doesNotMatch(JSON.stringify(events()), /private-secret|example@test/);
    if (log.includes("reload")) assert.ok(log.indexOf("commit") < log.indexOf("reload"));
    if (path === "filas") {
      assert.equal(
        (await call("put/filas/:name/ativo", { ativo: false }, { name: "q1-Sales" })).code,
        200,
      );
      assert.equal(events().at(-1).action, "queues.active");
    }
  });

test("client deletion rolls back dependents on failed audit and preserves unrelated tenants", async (t) => {
  const { call, db, audit, events, log } = setup(t);
  db.exec(`
    INSERT INTO clientes(id,tenant_id,razao_social) VALUES ('c5',5,'Cinco'),('c6',6,'Seis');
    INSERT INTO pesquisa_satisfacao(id,tenant_id) VALUES (15,5),(16,6);
    INSERT INTO pesquisa_perguntas(id_pesquisa) VALUES (15),(16);
  `);
  const remove = () => call("delete/clientes/:id", {}, { id: "c5" });
  audit.failAt = 1;
  assert.equal((await remove()).code, 500);
  assert.equal(audit.count, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM pesquisa_perguntas").get().n, 2);
  assert.ok(!log.includes("reload"));
  assert.equal((await remove()).code, 200);
  assert.equal(events()[0].tenantId, 5);
  assert.equal(db.prepare("SELECT id_pesquisa FROM pesquisa_perguntas").get().id_pesquisa, 16);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM clientes").get().n, 1);
  assert.equal((await remove()).code, 404);
});

test("linked extensions cannot leave orphan schedule members or queue agents", async (t) => {
  const { call, db, events } = setup(t);
  db.exec(
    "INSERT INTO ramais(tenant_id,endpoint_id) VALUES (1,'100'); INSERT INTO ramais_grupo_horario VALUES (1,'100')",
  );
  const remove = () => call("delete/ramais/:endpoint_id", {}, { endpoint_id: "100" });
  assert.equal((await remove()).code, 409);
  db.exec(
    "DELETE FROM ramais_grupo_horario; INSERT INTO filas_agentes VALUES ('1','q1','Local/100@fila-membro')",
  );
  assert.equal((await remove()).code, 409);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ramais").get().n, 1);
  assert.deepEqual(events(), []);
});

test("softphone cannot mutate admin collections, even with a tenant", async (t) => {
  const { call, events } = setup(t);
  for (const path of [
    "regras",
    "regras/predefinidas",
    "pesquisa-satisfacao",
    "ramais",
    "filas",
    "troncos",
    "uras",
    "audios/:tipo",
  ]) {
    assert.equal((await call("post/" + path, {}, {}, { authType: "ramal" })).code, 403);
  }
  assert.deepEqual(events(), []);
});
