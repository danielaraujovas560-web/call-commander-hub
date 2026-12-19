const pool = require("../config/db");
const { currentRole } = require("../services/access");

async function requireAdmin(req, res, next) {
  if (req.authType !== "user" || !req.userId || !req.roleVerified || req.role !== "admin")
    return res.status(403).json({ error: "Acesso restrito a administradores." });
  if (req.captureAudit) await req.captureAudit().catch(() => {});
  return next();
}
module.exports = { requireAdmin, getUserRole: (id) => currentRole(pool, id) };
