const { randomUUID } = require("node:crypto");
const { prepareMutation, commitMutation } = require("./audit-transaction");
const { synchronize } = require("./queue-member-sync");
const { origin } = require("./audit-origin");

function reject(status, message) {
  throw Object.assign(new Error(message), { status });
}

async function persist(conn, req, res, operation, audit) {
  const tenant = String(req.tenantId);
  const create = operation === "create",
    remove = operation === "delete";
  const id = create ? randomUUID() : req.params.id;
  const penalty = create && req.body?.penalty === undefined ? 0 : req.body?.penalty;
  if (!remove && (!Number.isInteger(penalty) || penalty < 0 || penalty > 100))
    reject(400, "Prioridade inválida. Use um inteiro de 0 a 100.");
  if (create && (typeof req.body?.ramal !== "string" || !/^[^\s\r\n]{1,10}$/.test(req.body.ramal)))
    reject(400, "Ramal inválido.");

  const mutation = await prepareMutation(conn, req, "queue_members." + operation, id, {
    operation,
  });
  const before = mutation.before;
  const [[fila]] = await conn.query(
    "SELECT name FROM filas WHERE tenant_id=? AND name=? FOR UPDATE",
    [tenant, create ? req.params.name : before.queue],
  );
  if (!fila) reject(404, "Fila não encontrada.");
  const [[extension]] = await conn.query(
    "SELECT ramal, nome, endpoint_id FROM ramais WHERE tenant_id=? AND ramal=? FOR UPDATE",
    [req.tenantId, create ? req.body.ramal : before.ramal],
  );
  if (!extension && !remove) reject(404, "Ramal não encontrado.");
  const iface = create ? `Local/${extension.endpoint_id}@fila-membro` : before.interface;
  const target = {
    tenant,
    id,
    operation,
    remove,
    queue: fila.name,
    interface: iface,
    stateInterface: create ? `Custom:${extension.endpoint_id}` : before.state_interface,
    memberName: create ? extension.nome : before.membername,
    penalty,
  };
  if (!remove && iface !== `Local/${extension.endpoint_id}@fila-membro`)
    reject(409, "Confira o vínculo entre o agente e o ramal.");
  if (
    [target.queue, iface, target.stateInterface, target.memberName].some((v) => /[\r\n\0]/.test(v))
  )
    reject(400, "Identificação do agente inválida.");

  if (create) {
    // The unique (tenant_id, queue, interface) key arbitrates concurrent inserts.
    await conn.query(
      `INSERT INTO filas_agentes (id,tenant_id,queue,interface,state_interface,penalty,membername,ramal)
       VALUES (?,?,?,?,?,?,?,?)`,
      [
        id,
        tenant,
        fila.name,
        iface,
        target.stateInterface,
        penalty,
        extension.nome,
        extension.ramal,
      ],
    );
  } else if (remove) {
    await conn.query("DELETE FROM filas_agentes WHERE id=? AND tenant_id=?", [id, tenant]);
  } else {
    await conn.query("UPDATE filas_agentes SET penalty=? WHERE id=? AND tenant_id=?", [
      penalty,
      id,
      tenant,
    ]);
  }
  await commitMutation(conn, req, res, mutation, { audit });
  return target;
}

function memberHandler(pool, ami, operation, audit = require("./admin-audit-instance")) {
  return async (req, res) => {
    if (
      req.authType !== "user" ||
      !req.userId ||
      !Number.isSafeInteger(req.tenantId) ||
      req.tenantId < 1
    )
      return res.status(403).json({ error: "Acesso negado." });
    let conn, target;
    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();
      target = await persist(conn, req, res, operation, audit);
    } catch (err) {
      if (conn) await conn.rollback().catch(() => {});
      if (err.code === "ER_DUP_ENTRY")
        return res.status(409).json({ error: "Este ramal já está nesta fila." });
      if ([400, 404, 409].includes(err.status))
        return res.status(err.status).json({ error: err.message });
      return res.status(500).json({ error: "Não foi possível salvar o agente." });
    } finally {
      conn?.release();
    }

    const confirmed = await synchronize(pool, ami, target);
    // Independent observation after commit. Do not roll back or duplicate the SQL event.
    const recorded = await audit
      .record({
        ...origin(req),
        actorId: req.userId,
        actorRole: req.role,
        tenantId: req.tenantId,
        resourceId: target.id,
        action: "queue_members.verify",
        status: 200,
        confirmed,
      })
      .catch(() => false);
    if (!recorded) console.warn("[fila-agente] Falha ao registrar a verificação AMI.");
    return res.json({
      ok: true,
      id: target.id,
      persisted: true,
      applied: confirmed ? "confirmed" : "unverified",
    });
  };
}

module.exports = { memberHandler };
