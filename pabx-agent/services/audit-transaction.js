const { origin } = require("./audit-origin");
// These helpers run on the SAME connection/transaction as the domain write.
const { specFor, readRow, compare } = require("./audit-snapshots");
const err = (status, message) => Object.assign(new Error(message), { status });
async function prepareMutation(
  conn,
  req,
  action,
  id,
  { context = {}, operation = "update", specAction = action } = {},
) {
  if (req.authType !== "user" || !req.userId)
    throw err(403, "Acesso restrito a usuários do painel.");
  const spec = specFor(specAction);
  if (!spec) throw Error("Recurso sem projeção de auditoria");
  const tenant = Number(req.tenantId),
    resourceId = String(id ?? "");
  const before =
    operation === "create"
      ? null
      : await readRow(conn, spec, resourceId, tenant, { ...context, lock: true });
  if (operation !== "create" && before === undefined) throw err(400, "Identificador inválido");
  if (operation !== "create" && !before) throw err(404, "Recurso não encontrado");
  return { spec, before, tenant, resourceId, action, operation, context };
}
async function stageMutation(
  conn,
  req,
  mutation,
  {
    newId = mutation.resourceId,
    context = mutation.context,
    status = 200,
    audit = require("./admin-audit-instance"),
  } = {},
) {
  const { spec, before, tenant, action, operation, resourceId } = mutation;
  const after = await readRow(conn, spec, String(newId), tenant, { ...context, lock: true });
  if (operation === "delete" ? after !== null : !after)
    throw err(409, "Não foi possível confirmar o resultado da operação");
  const changes = compare(before, after, { operation, mode: "transactional" });
  if (!changes) throw err(409, "Não foi possível confirmar os campos da operação");
  const user = req.authType === "user" && req.userId;
  if (user)
    await audit.recordInTransaction(conn, {
      ...origin(req),
      action,
      status,
      actorId: req.userId,
      actorRole: req.role,
      tenantId: spec.global
        ? Number(context.auditTenant ?? before?.tenant_id ?? after?.tenant_id) || null
        : tenant,
      resourceId: operation === "create" ? String(newId) : resourceId,
      changes,
      confirmed: true,
    });
  return changes;
}
async function finishMutations(
  conn,
  req,
  res,
  count,
  { audit = require("./admin-audit-instance") } = {},
) {
  await conn.commit();
  if (req.authType === "user" && req.userId) {
    for (let i = 0; i < count; i++) audit.committed();
    res.locals.adminAudit = { ...res.locals.adminAudit, auditCommitted: true };
  }
}
async function commitMutation(conn, req, res, mutation, options = {}) {
  const changes = await stageMutation(conn, req, mutation, options);
  await finishMutations(conn, req, res, 1, options);
  return changes;
}
module.exports = { prepareMutation, commitMutation, stageMutation, finishMutations };
