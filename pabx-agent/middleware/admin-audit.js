const { origin } = require("../services/audit-origin");
// Explicit allowlist: no raw URLs, headers, request bodies, or response payloads are persisted.
const { specFor, createCapture, compare } = require("../services/audit-snapshots");
const { attemptedFields } = require("../services/audit-outcome");
const tenantRules = require("../services/tenant-audit-rules").rules;
const rules = [
  ["GET", /^\/admin\/diagnostics\/metrics-export\/?$/, "diagnostics.export"],
  ["PUT", /^\/admin\/diagnostics\/alert-policy\/?$/, "diagnostics.thresholds"],
  ["PUT", /^\/admin\/audit\/retention\/?$/, "audit.retention"],
  ["GET", /^\/admin\/audit\/export\/?$/, "audit.export"],
  ["POST", /^\/tenants\/?$/, "tenants.upsert"],
  ["POST", /^\/admin\/diagnostics\/notifications\/([^/]+)\/read\/?$/, "notifications.read"],
  ["GET", /^\/admin\/diagnostics\/alert-simulation\/?$/, "diagnostics.simulation"],
  ["GET", /^\/siptrace\/calls\/([^/]+)\/?$/, "siptrace.access"],
  ["POST", /^\/admin\/users\/?$/, "users.create"],
  ["PUT", /^\/admin\/users\/([^/]+)\/?$/, "users.update"],
  ["POST", /^\/admin\/users\/([^/]+)\/delete\/?$/, "users.delete"],
  ["POST", /^\/admin\/users\/([^/]+)\/role\/?$/, "users.role"],
  ["POST", /^\/admin\/tenant-links\/?$/, "tenants.link"],
  ["DELETE", /^\/admin\/tenant-links\/?$/, "tenants.unlink"],
  ["POST", /^\/clientes\/?$/, "clients.create"],
  ["PUT", /^\/clientes\/([^/]+)\/?$/, "clients.update"],
  ["PUT", /^\/clientes\/([^/]+)\/configuracoes\/?$/, "clients.limits"],
  ["DELETE", /^\/clientes\/([^/]+)\/?$/, "clients.delete"],
  ["PUT", /^\/config-geral\/([^/]+)\/?$/, "config.update"],
  ["POST", /^\/firewall\/?$/, "firewall.create"],
  ["DELETE", /^\/firewall\/([^/]+)\/?$/, "firewall.delete"],
  ["POST", /^\/admin\/diagnostics\/alerts\/([^/]+)\/ack\/?$/, "diagnostics.ack"],
  ["PUT", /^\/admin\/diagnostics\/notification-settings\/?$/, "notifications.configure"],
  ["POST", /^\/admin\/diagnostics\/notifications\/test\/?$/, "notifications.test"],
  ["POST", /^\/admin\/diagnostics\/notification-baileys\/connect\/?$/, "notifications.connect"],
  [
    "POST",
    /^\/admin\/diagnostics\/notification-baileys\/disconnect\/?$/,
    "notifications.disconnect",
  ],
];
const extraTenant = [
  [
    "GET",
    /^\/cdr\/exportar\/(?:geral|fila|ura|ura-ia|ddd|satisfacao|pesquisa|cidades-entrada|cidades-saida)\/?$/,
    "cdr.export",
  ],
  ["GET", /^\/gravacoes\/[^/]+\/([^/]+)\/?$/, "recordings.access"],
  ["GET", /^\/cdr\/ura\/([^/]+)\/extrato-ia\/?$/, "cdr.ai_access"],
  ["POST", /^\/conferencias-controle\/[^/]+\/([^/]+)\/mute\/?$/, "conferences.mute"],
];
function matchTenant(method, path) {
  for (const [verb, pattern, action] of [...tenantRules, ...extraTenant]) {
    if (method !== verb) continue;
    const found = pattern.exec(path);
    if (found) return { action, resourceId: found[1] || null, tenantScoped: true };
  }
  return null;
}
function match(method, path) {
  for (const [verb, pattern, action] of rules) {
    if (method !== verb) continue;
    const found = pattern.exec(path);
    if (found) return { action, resourceId: found[1] || null };
  }
  return matchTenant(method, path);
}
function auditMiddleware(audit, { pool } = {}) {
  const capture = createCapture(pool);
  return (req, res, next) => {
    if (req.authType !== "user" || !req.userId) return next();
    const matched = match(req.method, req.path);
    if (!matched) return next();
    const attempted = attemptedFields(matched.action, req.body);
    const spec = specFor(matched.action),
      op = matched.action.split(".")[1],
      operation = op === "create" ? "create" : op === "delete" ? "delete" : "update";
    let authorized = false,
      before;
    const context = () => ({
      parent: req.params?.ura_identifier || req.path.split("/")[2],
      regra: req.path.split("/")[3],
      tipo: req.path.split("/")[4],
    });
    req.captureAudit = async () => {
      if (authorized || !spec) return;
      authorized = true;
      if (operation !== "create")
        before = await capture.read(spec, matched.resourceId, Number(req.tenantId), context());
    };
    res.once("finish", () => {
      void (async () => {
        const detail = res.locals.adminAudit || {},
          status = res.statusCode,
          ok = status >= 200 && status < 300;
        if (detail.auditCommitted === true && ok) return;
        let changes = ok ? detail.changes : null;
        const resourceId = detail.resourceId ?? matched.resourceId;
        const tenantId = matched.tenantScoped
          ? Number.isSafeInteger(Number(req.tenantId)) && Number(req.tenantId) > 0
            ? Number(req.tenantId)
            : null
          : (detail.tenantId ?? null);
        if (ok && !changes && spec && authorized) {
          const after = await capture.read(
            spec,
            String(detail.newResourceId ?? resourceId ?? ""),
            Number(req.tenantId),
            { ...context(), ...detail.snapshotContext },
          );
          if (operation === "create" && after) changes = compare(null, after, { operation });
          else if (operation === "delete" && before && after === null)
            changes = compare(before, null, { operation });
          else if (operation === "update" && before && after) changes = compare(before, after);
        }
        await audit.record({
          ...origin(req),
          ...matched,
          actorId: req.userId,
          actorRole: req.role,
          status,
          resourceId,
          tenantId,
          changes,
          attempted,
          confirmed: detail.confirmed === true,
          noChange: detail.noChange === true,
        });
      })().catch(() => {});
    });
    next();
  };
}
module.exports = { auditMiddleware, match };
