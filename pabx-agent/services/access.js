const { state } = require("./session-state");
const positive = (n) =>
  ["string", "number"].includes(typeof n) &&
  /^[1-9][0-9]*$/.test(String(n)) &&
  Number.isSafeInteger(Number(n));

function identity(p) {
  if (
    !p ||
    typeof p.sub !== "string" ||
    !p.sub ||
    !positive(p.exp) ||
    typeof p.exp !== "number" ||
    p.exp <= Date.now() / 1000
  )
    return null;
  if (
    p.type === "ramal" &&
    p.endpoint_id === p.sub &&
    positive(p.tenant_id) &&
    p.role === undefined &&
    (p.sid === undefined || positive(p.sid))
  )
    return "ramal";
  if (
    (p.type === "user" || p.type === undefined) &&
    ["admin", "cliente"].includes(p.role) &&
    p.endpoint_id === undefined &&
    p.tenant_id === undefined &&
    p.sid === undefined
  )
    return "user";
  return null;
}

async function currentRole(pool, id) {
  const [[row]] = await pool.query(
    `SELECT p.id, (SELECT role FROM user_roles WHERE user_id=p.id ORDER BY role LIMIT 1) AS role
       FROM profiles p WHERE p.id=? LIMIT 1`,
    [id],
  );
  return row ? (row.role === "admin" ? "admin" : "cliente") : null;
}

async function activeExtension(pool, p) {
  // Older softphones also reach conference routes through this agent.
  const params = [p.tenant_id, p.sub];
  let filter = "";
  if (p.sid !== undefined) {
    filter = ` AND EXISTS (SELECT 1 FROM ramal_sessions s WHERE s.id=?
      AND s.tenant_id=r.tenant_id AND s.endpoint_id=CONCAT(r.endpoint_id,'-web')
      AND s.revoked_at IS NULL AND s.expires_at > NOW())`;
    params.push(p.sid);
  }
  const [[row]] = await pool.query(
    "SELECT 1 FROM ramais r WHERE r.tenant_id=? AND r.endpoint_id=?" + filter + " LIMIT 1",
    params,
  );
  return !!row;
}

function softphoneRoute(method, path) {
  const route = path.replace(/\/$/, "");
  switch (method) {
    case "GET":
      return (
        [
          "/ws/ramais/token",
          "/ws/ramais-info",
          "/ramais-agenda",
          "/conferencias-agenda",
          "/conferencias-softphone/estado",
        ].includes(route) ||
        /^\/conferencias-softphone\/salas\/[1-9][0-9]*\/participantes$/.test(route)
      );
    case "POST":
      return /^\/conferencias-softphone\/(mute|convidar|temporaria)$/.test(route);
    case "PUT":
      return route === "/api/mobile-push/devices";
    case "DELETE":
      return /^\/api\/mobile-push\/devices\/[^/]+$/.test(route);
    default:
      return false;
  }
}

async function authorize(pool, p, fingerprint, store = state()) {
  const type = identity(p);
  if (!type) return null;
  if (type === "ramal") return (await activeExtension(pool, p)) ? { type } : null;
  if (store.revoked(fingerprint)) return null;
  const role = await currentRole(pool, p.sub);
  if (!role || store.revoked(fingerprint)) return null;
  // A promotion requires a fresh login. A demotion applies immediately.
  return { type, role: role === "admin" && p.role === "admin" ? "admin" : "cliente" };
}
module.exports = { positive, identity, authorize, currentRole, softphoneRoute };
