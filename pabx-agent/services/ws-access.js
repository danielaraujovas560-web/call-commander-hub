const { randomUUID } = require("node:crypto");
const { authorize, positive } = require("./access");
const { state } = require("./session-state");

function issueTicket(req, secret) {
  const principal =
    req.authType === "ramal"
      ? { sub: req.ramalEndpointId, endpoint_id: req.ramalEndpointId, sid: req.ramalSessionId }
      : { sub: req.userId, role: req.role };
  const exp = Math.min(req.accessExpiry, Math.floor(Date.now() / 1000) + 60);
  return require("jsonwebtoken").sign(
    {
      ...principal,
      type: "ramal_ws",
      tenant_id: req.tenantId,
      key: req.sessionKey,
      accessExp: req.accessExpiry,
      exp,
    },
    secret,
    { algorithm: "HS256", jwtid: randomUUID() },
  );
}

async function allowed(claims, pool, store) {
  const { endpoint_id, tenant_id, sub, sid, role, accessExp: exp, key } = claims;
  if (!positive(tenant_id) || !/^[a-f0-9]{64}$/.test(key)) return false;
  const principal =
    endpoint_id !== undefined
      ? { type: "ramal", endpoint_id, sub, tenant_id, sid, role, exp }
      : { type: "user", sub, role, exp, sid };
  const access = await authorize(pool, principal, key, store);
  if (!access) return false;
  if (access.type === "ramal" || access.role === "admin") return true;
  const [[link]] = await pool.query(
    "SELECT 1 FROM tenants_link WHERE user_id=? AND tenant_id=? LIMIT 1",
    [sub, tenant_id],
  );
  return !!link;
}

async function authenticate(ws, req, secret) {
  ws.on("error", () => ws.terminate());
  const url = req.url;
  const timeout = setTimeout(() => ws.terminate(), 5000);
  try {
    const jwt = require("jsonwebtoken");
    const pool = require("../config/db");
    const ticket = new URL(url, "http://localhost").searchParams.get("ticket");
    if (!ticket || ticket.length > 4096) throw Error();
    const claims = jwt.verify(ticket, secret, { algorithms: ["HS256"], maxAge: "60s" });
    if (
      claims.type !== "ramal_ws" ||
      !Number.isSafeInteger(claims.exp) ||
      !Number.isSafeInteger(claims.accessExp) ||
      claims.exp > claims.accessExp ||
      typeof claims.jti !== "string" ||
      !/^[a-f0-9-]{36}$/.test(claims.jti)
    )
      throw Error();
    const store = state();
    if (
      !store.consume("ws:" + claims.jti, claims.exp) ||
      !(await allowed(claims, pool, store)) ||
      ws.readyState !== 1 ||
      claims.exp <= Date.now() / 1000
    )
      throw Error();

    // The ticket only admits the connection. The parent session limits its lifetime.
    const expiry = setTimeout(
      () => ws.terminate(),
      Math.max(1, claims.accessExp * 1000 - Date.now()),
    );
    let checking = false;
    const timer = setInterval(async () => {
      if (checking) return ws.terminate();
      checking = true;
      try {
        if (!(await allowed(claims, pool, store))) ws.terminate();
      } catch {
        ws.terminate();
      } finally {
        checking = false;
      }
    }, 30000);
    ws.once("close", () => {
      clearTimeout(expiry);
      clearInterval(timer);
    });
    return claims;
  } catch {
    ws.close(1008, "não autenticado");
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
module.exports = { allowed, issueTicket, authenticate };
