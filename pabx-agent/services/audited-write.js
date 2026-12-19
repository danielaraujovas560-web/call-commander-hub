const { commitMutation } = require("./audit-transaction");

function invalid(status, message) {
  return Object.assign(new Error(message), { status });
}

function panelUser(req, res, next) {
  if (req.authType !== "user" || !req.userId)
    return res.status(403).json({ error: "Acesso restrito a usuários do painel." });
  return next();
}

function writeError(res, error) {
  if (error.code === "ER_DUP_ENTRY")
    return res.status(409).json({ error: "Registro já existente." });
  if ([400, 403, 404, 409].includes(error.status))
    return res.status(error.status).json({ error: error.message });
  return res.status(500).json({ error: "Não foi possível confirmar a gravação." });
}

// Return only after releasing the connection. External effects run in the caller.
async function auditedWrite(pool, req, res, write) {
  if (req.authType !== "user" || !req.userId) throw invalid(403, "Acesso negado.");
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const { mutation, value, status = 200 } = await write(conn);
    await commitMutation(conn, req, res, mutation, { status });
    return value;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

module.exports = { auditedWrite, invalid, writeError, panelUser };

// An external failure after commit cannot reverse the SQL transaction.
async function observeEffect(req, action, id, effect) {
  let confirmed = false;
  try {
    await effect();
    confirmed = true;
  } catch {
    console.warn("[audit] Efeito externo não confirmado", action);
  }
  const audit = require("./admin-audit-instance");
  const { origin } = require("./audit-origin");
  await audit
    .record({
      ...origin(req),
      action,
      actorId: req.userId,
      actorRole: req.role,
      resourceId: String(id),
      tenantId: req.tenantId ?? null,
      status: 200,
      confirmed,
    })
    .catch(() => false);
  return confirmed;
}
module.exports.observeEffect = observeEffect;
