const pool = require("../config/db");

async function resolveTenantId(userId, role, override) {
  if (override != null && override !== "") {
    if (
      (typeof override !== "string" && typeof override !== "number") ||
      !/^\d+$/.test(String(override)) ||
      !Number.isSafeInteger(Number(override)) ||
      Number(override) <= 0
    )
      throw new Error("Tenant inválido.");
    const overrideId = Number(override);
    if (role === "admin") return overrideId;

    const [[linked]] = await pool.query(
      "SELECT 1 AS ok FROM tenants_link WHERE user_id = ? AND tenant_id = ? LIMIT 1",
      [userId, overrideId],
    );
    if (linked) return overrideId;

    throw new Error("Sem permissão para este tenant.");
  }

  const [[link]] = await pool.query(
    `SELECT tenant_id FROM tenants_link WHERE user_id = ?
     ORDER BY is_default DESC, created_at DESC LIMIT 1`,
    [userId],
  );
  if (link) return Number(link.tenant_id);

  if (role === "admin") {
    const [[anyLink]] = await pool.query(
      "SELECT tenant_id FROM tenants_link ORDER BY created_at ASC LIMIT 1",
    );
    if (anyLink) return Number(anyLink.tenant_id);
    throw new Error(
      "Nenhum tenant cadastrado no sistema. Crie um usuário cliente vinculado a um tenant_id primeiro.",
    );
  }

  throw new Error(
    "Nenhum tenant vinculado ao seu usuário. Peça a um administrador para vincular seu acesso.",
  );
}

// Mantemos o getTenant por compatibilidade se alguma rota legada ainda o chamar diretamente,
// mas agora ele é seguro e lê o tenant já validado do req.
function getTenant(req, res) {
  const debugTenant = getDebugTenant(req);

  if (debugTenant !== null) {
    return debugTenant;
  }

  const tenant = Number(req.tenantId);
  if (Number.isSafeInteger(tenant) && tenant > 0) return tenant;

  if (res && !res.headersSent) {
    res.status(403).json({ error: "Tenant não autorizado." });
  }
  return null;
}

function getDebugTenant(req) {
  if (process.env.NODE_ENV !== "development") {
    return null;
  }

  if (process.env.ALLOW_DEBUG_TENANT !== "true") {
    return null;
  }

  // Esta propriedade deve ser preenchida pelo middleware
  // após validar um token de teste específico.
  if (req.auth?.canDebugTenant !== true) {
    return null;
  }

  const valor = req.get("X-Debug-Tenant");

  if (valor === undefined) return null;

  const tenant = Number(valor);

  if (!Number.isSafeInteger(tenant) || tenant <= 0) {
    return null;
  }

  return tenant;
}

module.exports = {
  resolveTenantId,
  getTenant,
};
