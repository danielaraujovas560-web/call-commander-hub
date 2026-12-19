const jwt = require("jsonwebtoken");
const pool = require("../config/db");
const { fingerprint } = require("../services/session-state");
const { identity, authorize, softphoneRoute } = require("../services/access");

async function requireJwt(req, res, next) {
  const match = /^Bearer ([^\s]+)$/.exec(req.headers.authorization || "");
  if (!match) return res.status(401).json({ error: "sem token" });
  let claims;
  try {
    claims = jwt.verify(match[1], process.env.JWT_SECRET, { algorithms: ["HS256"] });
    if (!identity(claims)) throw Error();
  } catch {
    return res.status(401).json({ error: "token inválido" });
  }
  const key = fingerprint(match[1]);
  let access;
  try {
    access = await authorize(pool, claims, key);
  } catch {
    return res.status(503).json({ error: "Validação de sessão indisponível." });
  }
  if (!access) return res.status(401).json({ error: "Sessão inválida." });
  req.authType = access.type;
  req.accessExpiry = claims.exp;
  req.sessionKey = key;
  if (access.type === "ramal") {
    if (!softphoneRoute(req.method, req.path))
      return res.status(403).json({ error: "Rota restrita." });
    req.ramalEndpointId = claims.sub;
    req.ramalTenantId = Number(claims.tenant_id);
    req.ramalSessionId = claims.sid;
  } else {
    if (req.directSoftphone)
      return res.status(403).json({ error: "Assinatura do painel obrigatória." });
    req.userId = claims.sub;
    req.role = access.role;
    req.roleVerified = true;
  }
  return next();
}
module.exports = requireJwt;
