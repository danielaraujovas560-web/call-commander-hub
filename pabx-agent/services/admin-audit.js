const { randomUUID } = require("node:crypto");
const { cleanOrigin } = require("./audit-origin");
const { cleanFieldChanges } = require("./audit-snapshots");
const { outcomes, state, cleanAttempted, validDate } = require("./audit-outcome");
const actions = new Set([
  "audio.cleanup",
  "firewall.apply",
  "queue_members.verify",
  "auth.login",
  "users.create",
  "users.update",
  "users.delete",
  "users.role",
  "tenants.link",
  "tenants.unlink",
  "clients.create",
  "clients.update",
  "clients.limits",
  "clients.delete",
  "config.update",
  "firewall.create",
  "firewall.delete",
  "diagnostics.ack",
  "diagnostics.thresholds",
  "diagnostics.export",
  "notifications.configure",
  "notifications.test",
  "notifications.connect",
  "notifications.disconnect",
]);
for (const action of require("./tenant-audit-rules").actions) actions.add(action);
for (const action of [
  "auth.logout",
  "softphone.login",
  "softphone.refresh",
  "softphone.logout",
  "tenants.upsert",
  "notifications.read",
  "diagnostics.simulation",
  "recordings.access",
  "cdr.ai_access",
  "siptrace.access",
  "conferences.mute",
  "audit.export",
  "cdr.export",
  "audit.retention",
])
  actions.add(action);
const short = (value, max = 128) => (typeof value === "string" ? value.slice(0, max) : null);
const identifier = (value) =>
  typeof value === "string" && /^[a-zA-Z0-9_.:+-]{1,128}$/.test(value) ? value : null;
const safeConfigKeys = new Set([
  "modulos.ia",
  "modulos.pesquisa_satisfacao",
  "modulos.cdr_csv",
  "firewall.auto_block",
  "firewall.max_auth_failures",
  "auditoria.retencao",
]);
function safeConfigValue(v) {
  return typeof v === "boolean" ||
    (typeof v === "number" && Number.isFinite(v)) ||
    (typeof v === "string" && /^(true|false|\d{1,12})$/.test(v))
    ? v
    : null;
}
function cleanChanges(changes) {
  if (!changes) return null;
  if (changes.fields) return cleanFieldChanges(changes);
  if (safeConfigKeys.has(changes.key))
    return {
      key: changes.key,
      before: safeConfigValue(changes.before),
      after: safeConfigValue(changes.after),
    };
  if (changes.key === "ativo") {
    const flag = (v) =>
      v === true || v === 1 || v === "1"
        ? true
        : v === false || v === 0 || v === "0"
          ? false
          : null;
    return { key: "ativo", before: flag(changes.before), after: flag(changes.after) };
  }
  return null;
}
function parseChanges(raw) {
  try {
    return raw ? cleanChanges(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}
function parseAttempted(action, raw) {
  try {
    return cleanAttempted(action, JSON.parse(raw || "[]"));
  } catch {
    return [];
  }
}
function normalize(e) {
  if (!actions.has(e.action)) throw Error("Ação de auditoria inválida");
  if (!Number.isInteger(e.status) || e.status < 100 || e.status > 599)
    throw Error("Status inválido");
  const changes = cleanChanges(e.changes),
    result = state(e, changes);
  return {
    ...cleanOrigin(e),
    id: randomUUID(),
    actorId: identifier(e.actorId),
    actorRole: ["admin", "cliente"].includes(e.actorRole) ? e.actorRole : null,
    action: e.action,
    resourceId: identifier(e.resourceId),
    tenantId: Number.isSafeInteger(e.tenantId) && e.tenantId > 0 ? e.tenantId : null,
    status: e.status,
    changes,
    ...result,
    attempted: result.outcome === "failure" ? cleanAttempted(e.action, e.attempted) : [],
  };
}
function createAudit({
  pool,
  dev = process.env.DIAGNOSTICS_SIMULATION === "true",
  maxPending = 100,
}) {
  const table = dev ? "audit_admin_events_dev" : "audit_admin_events";
  let ready = false,
    initPromise = null,
    pending = 0,
    written = 0,
    failed = 0,
    dropped = 0;
  async function init() {
    if (ready) return;
    if (!initPromise)
      initPromise = pool
        .query(
          "CREATE TABLE IF NOT EXISTS " +
            table +
            " (id CHAR(36) NOT NULL PRIMARY KEY,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),actor_id VARCHAR(128) NULL,actor_role VARCHAR(16) NULL,action VARCHAR(64) NOT NULL,resource_id VARCHAR(128) NULL,tenant_id BIGINT UNSIGNED NULL,http_status SMALLINT UNSIGNED NOT NULL,changes_json LONGTEXT NULL,INDEX idx_time(created_at,id),INDEX idx_actor(actor_id,created_at),INDEX idx_action(action,created_at),INDEX idx_tenant(tenant_id,created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        )
        .then(() =>
          pool.query(
            "ALTER TABLE " +
              table +
              " ADD COLUMN IF NOT EXISTS actor_name_snapshot VARCHAR(255) NULL, ADD COLUMN IF NOT EXISTS outcome VARCHAR(16) NULL, ADD COLUMN IF NOT EXISTS error_code VARCHAR(32) NULL, ADD COLUMN IF NOT EXISTS attempted_json TEXT NULL, ADD COLUMN IF NOT EXISTS source_ip VARCHAR(45) NULL, ADD COLUMN IF NOT EXISTS source_kind VARCHAR(20) NULL, ADD COLUMN IF NOT EXISTS user_agent VARCHAR(512) NULL",
          ),
        )
        .then(() => {
          ready = true;
        })
        .finally(() => {
          initPromise = null;
        });
    return initPromise;
  }
  async function insert(conn, e) {
    await conn.query(
      "INSERT INTO " +
        table +
        " (id,actor_id,actor_role,action,resource_id,tenant_id,http_status,changes_json,actor_name_snapshot,outcome,error_code,attempted_json,source_ip,source_kind,user_agent) VALUES (?,?,?,?,?,?,?,?,(SELECT LEFT(nome,255) FROM profiles WHERE id=? LIMIT 1),?,?,?,?,?,?)",
      [
        e.id,
        e.actorId,
        e.actorRole,
        e.action,
        e.resourceId,
        e.tenantId,
        e.status,
        e.changes ? JSON.stringify(e.changes) : null,
        e.actorId,
        e.outcome,
        e.errorCode,
        e.attempted.length ? JSON.stringify(e.attempted) : null,
        e.sourceIp,
        e.sourceKind,
        e.userAgent,
      ],
    );
  }
  async function recordInTransaction(conn, event) {
    try {
      if (!ready) throw Error("Auditoria indisponível");
      const e = normalize(event);
      await insert(conn, e);
      return e.id;
    } catch (err) {
      failed++;
      throw err;
    }
  }
  function committed() {
    written++;
  }
  async function record(event) {
    if (pending >= maxPending) {
      dropped++;
      return false;
    }
    pending++;
    try {
      const e = normalize(event);
      await init();
      await insert(pool, e);
      written++;
      return true;
    } catch {
      failed++;
      return false;
    } finally {
      pending--;
    }
  }
  async function list(filters = {}, conn = pool, knownTotal) {
    await init();
    const limit = Math.min(
        100,
        Math.max(1, Number.isSafeInteger(Number(filters.limit)) ? Number(filters.limit) : 50),
      ),
      page = Math.min(
        10000,
        Math.max(1, Number.isSafeInteger(Number(filters.page)) ? Number(filters.page) : 1),
      );
    const clauses = [],
      args = [];
    for (const [key, index] of [
      ["category", 0],
      ["operation", 1],
    ]) {
      if (filters[key]) {
        const matching = [...actions].filter((a) => a.split(".")[index] === filters[key]);
        if (!matching.length) throw Error("Filtro inválido");
        clauses.push("a.action IN (" + matching.map(() => "?").join(",") + ")");
        args.push(...matching);
      }
    }
    if (filters.action) {
      if (!actions.has(filters.action)) throw Error("Ação inválida");
      clauses.push("a.action=?");
      args.push(filters.action);
    }
    if (filters.resource) {
      const resource = identifier(filters.resource);
      if (!resource) throw Error("Recurso inválido");
      clauses.push("a.resource_id=?");
      args.push(resource);
    }
    if (filters.actor) {
      const actor = String(filters.actor).trim();
      if (!actor || actor.length > 128) throw Error("Usuário inválido");
      clauses.push(
        "(a.actor_id=? OR LOCATE(?,COALESCE(a.actor_name_snapshot,p.nome,''))>0 OR (a.action LIKE 'softphone.%' AND a.resource_id=?))",
      );
      args.push(actor, actor, actor);
    }
    if (filters.tenant) {
      const term = String(filters.tenant).trim();
      if (!term || term.length > 128) throw Error("Cliente inválido");
      if (/^\d+$/.test(term) && Number.isSafeInteger(Number(term)) && Number(term) > 0) {
        clauses.push("a.tenant_id=?");
        args.push(Number(term));
      } else {
        clauses.push(
          "EXISTS(SELECT 1 FROM clientes c WHERE c.tenant_id=a.tenant_id AND LOCATE(?,c.razao_social)>0)",
        );
        args.push(term);
      }
    }
    const resolvedOutcome =
      "COALESCE(a.outcome,CASE WHEN a.http_status NOT BETWEEN 200 AND 299 THEN 'failure' WHEN a.action IN ('auth.login','auth.logout','softphone.login','softphone.refresh','softphone.logout') THEN 'success' ELSE 'unverified' END)";
    if (filters.outcome) {
      if (!outcomes.includes(filters.outcome)) throw Error("Resultado inválido");
      clauses.push(resolvedOutcome + "=?");
      args.push(filters.outcome);
    }
    const days = filters.days == null ? 1 : Number(filters.days);
    if (![1, 7, 30, 90].includes(days)) throw Error("Período inválido");
    if (filters.from || filters.to) {
      if (
        !validDate(filters.from) ||
        !validDate(filters.to) ||
        filters.from > filters.to ||
        (Date.parse(filters.to) - Date.parse(filters.from)) / 86400000 > 90
      )
        throw Error("Intervalo inválido");
      clauses.push("a.created_at>=? AND a.created_at<DATE_ADD(?,INTERVAL 1 DAY)");
      args.push(filters.from, filters.to);
    } else {
      clauses.push(
        conn === pool
          ? "a.created_at>=DATE_SUB(NOW(),INTERVAL ? DAY)"
          : "a.created_at>=DATE_SUB(?,INTERVAL ? DAY)",
      );
      if (conn !== pool) args.push(filters.before);
      args.push(days);
    }
    if (filters.before) {
      if (
        typeof filters.before !== "string" ||
        !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{3})?$/.test(filters.before)
      )
        throw Error("Data inválida");
      clauses.push("a.created_at<=?");
      args.push(filters.before);
    }
    const where = " WHERE " + clauses.join(" AND "),
      from = " FROM " + table + " a LEFT JOIN profiles p ON p.id=a.actor_id";
    let total = knownTotal;
    if (total === undefined) {
      const [[count]] = await conn.query("SELECT COUNT(*) AS total" + from + where, args);
      total = Number(count.total);
    }
    if (conn !== pool && total > 1000) return { total, items: [] };
    const [rows] = await conn.query(
      "SELECT a.id,DATE_FORMAT(a.created_at,'%Y-%m-%d %H:%i:%s') AS created_at,a.actor_id,a.actor_role,a.action,a.resource_id,a.tenant_id,(SELECT c.razao_social FROM clientes c WHERE c.tenant_id=a.tenant_id ORDER BY c.id LIMIT 1) AS client_name,a.http_status,a.source_ip,a.source_kind,a.user_agent,a.changes_json,a.attempted_json,a.error_code,COALESCE(a.actor_name_snapshot,p.nome) AS actor_name," +
        resolvedOutcome +
        " AS outcome" +
        from +
        where +
        " ORDER BY a.created_at DESC,a.id DESC LIMIT ? OFFSET ?",
      [...args, limit, (page - 1) * limit],
    );
    return {
      page,
      limit,
      total,
      items: rows.map(({ changes_json, attempted_json, ...row }) => ({
        ...row,
        changes: parseChanges(changes_json),
        attempted: parseAttempted(row.action, attempted_json),
        error_code: row.error_code || (row.outcome === "failure" ? "rejected" : null),
      })),
      status: snapshot(),
    };
  }
  async function cutoff(conn) {
    const [[row]] = await conn.query("SELECT DATE_FORMAT(NOW(3),'%Y-%m-%d %H:%i:%s.%f') AS at");
    return row.at.slice(0, 23);
  }
  async function withExportSnapshot(read) {
    await init();
    const conn = await pool.getConnection();
    try {
      await conn.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await conn.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
      const before = await cutoff(conn);
      const result = await read(before, (filters, total) =>
        list({ ...filters, before }, conn, total),
      );
      await conn.commit();
      return result;
    } catch (error) {
      await conn.rollback().catch(() => {});
      throw error;
    } finally {
      conn.release();
    }
  }
  function snapshot() {
    return { ready, pending, written, failed, dropped, environment: dev ? "dev" : "production" };
  }
  return { init, record, recordInTransaction, committed, list, withExportSnapshot, snapshot };
}
module.exports = { createAudit, normalize, cleanChanges, actions };
