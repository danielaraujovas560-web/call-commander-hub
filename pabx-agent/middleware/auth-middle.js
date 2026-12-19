const { resolveTenantId } = require("../utils/tenant");
const { positive } = require("../services/access");

async function tenantMiddleware(req, res, next) {
  if (req.authType !== "ramal" && !(req.authType === "user" && req.userId && req.roleVerified))
    return res.status(401).json({ error: "Usuário não autenticado." });
  if (["/tenant/resolve", "/tenants", "/my/tenants"].includes(req.path.replace(/\/$/, "")))
    return next();

  const hints = [req.headers["x-tenant-id"], req.query?.tenant_id, req.body?.tenant_id].filter(
    (v) => v != null,
  );
  if (hints.some((v) => !positive(v) || Number(v) !== Number(hints[0])))
    return res.status(403).json({ error: "Tenant inválido ou divergente." });
  try {
    const id =
      req.authType === "ramal"
        ? req.ramalTenantId
        : await resolveTenantId(req.userId, req.role, hints[0]);
    if (!positive(id) || (hints.length && Number(hints[0]) !== Number(id)))
      return res.status(403).json({ error: "Tenant inválido." });
    req.tenantId = Number(id);
    if (req.captureAudit) await req.captureAudit().catch(() => {});
  } catch {
    return res.status(403).json({ error: "Acesso negado ao tenant." });
  }
  return next();
}
module.exports = tenantMiddleware;
