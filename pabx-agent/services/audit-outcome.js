const { specFor } = require("./audit-snapshots");
const outcomes = ["success", "failure", "unchanged", "observed", "unverified"];
const nonMutations = new Set([
  "auth.login",
  "auth.logout",
  "softphone.login",
  "softphone.logout",
  "softphone.refresh",
  "notifications.test",
  "diagnostics.simulation",
  "diagnostics.export",
  "recordings.access",
  "cdr.ai_access",
  "siptrace.access",
  "audit.export",
  "cdr.export",
]);
function failureCode(status) {
  return status === 400 || status === 422
    ? "validation"
    : status === 401
      ? "authentication"
      : status === 403
        ? "forbidden"
        : status === 404
          ? "not_found"
          : status === 409
            ? "conflict"
            : status === 429
              ? "rate_limited"
              : status >= 500
                ? "server_error"
                : "rejected";
}
function state(event, changes) {
  if (event.status < 200 || event.status >= 300)
    return { outcome: "failure", errorCode: failureCode(event.status) };
  const changed = changes?.fields
    ? changes.fields.some((f) => f.state !== "unchanged")
    : changes
      ? !Object.is(changes.before, changes.after)
      : null;
  if (
    event.confirmed === true ||
    changes?.mode === "transactional" ||
    changes?.mode === "configuration" ||
    changes?.key === "ativo"
  )
    return {
      outcome: changed === false || event.noChange === true ? "unchanged" : "success",
      errorCode: null,
    };
  if (changed !== null) return { outcome: changed ? "observed" : "unchanged", errorCode: null };
  return { outcome: nonMutations.has(event.action) ? "success" : "unverified", errorCode: null };
}
// Store only known submitted field names, never values, in rejected attempts.
const extra = [
  "regra_nome",
  "password",
  "senha",
  "endpoint_ids",
  "regras_ids",
  "ramais",
  "perguntas",
  "valor",
  "role",
  "tenant_id",
  "user_id",
  "label",
  "is_default",
  "id",
  "nome",
  "ip",
  "tipo",
  "motivo",
  "expires_at",
  "channel",
  "monitorEnabled",
  "notificationsEnabled",
  "minSeverity",
  "events",
  "webhook",
  "telegram",
  "baileys",
  "email",
  "cnpj",
  "login",
  "token",
  "headers",
  "url",
  "numero",
  "destino",
  "canal",
  "provedor",
  "meta",
  "audio",
  "display_name",
  "ativo",
];
function attemptedFields(action, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return [];
  const spec = specFor(action === "extensions.password" ? "extensions.update" : action),
    allowed = new Set([
      ...extra,
      ...(spec?.fields || "").split(" "),
      ...(spec?.secret || "").split(" "),
      ...(spec?.extra || []).flatMap((e) => (e.fields || "").split(" ")),
    ]);
  return Object.keys(body)
    .filter((k) => allowed.has(k))
    .sort()
    .slice(0, 60);
}
function cleanAttempted(action, fields) {
  return attemptedFields(
    action,
    Object.fromEntries(
      (Array.isArray(fields) ? fields : [])
        .slice(0, 60)
        .filter((k) => typeof k === "string")
        .map((k) => [k, true]),
    ),
  );
}
function validDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s;
}
module.exports = { outcomes, state, attemptedFields, cleanAttempted, validDate };
