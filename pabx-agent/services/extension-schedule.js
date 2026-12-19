const { prepareMutation, commitMutation } = require("./audit-transaction");
const slugName = require("../utils/slug");

const MAX_MEMBERS = 1000;
const time = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const days = /^(mon|tue|wed|thu|fri|sat|sun)$/;

function parseMembers(input) {
  if (
    !Array.isArray(input) ||
    input.length > MAX_MEMBERS ||
    input.some((id) => typeof id !== "string" || !/^[a-zA-Z0-9_.:+-]{1,40}$/.test(id))
  ) {
    return null;
  }
  return [...new Set(input)].sort();
}

function validRule({ nome, dias, hora_inicial, hora_final }) {
  return (
    typeof nome === "string" &&
    nome.length <= 100 &&
    slugName(nome) &&
    typeof dias === "string" &&
    dias.length <= 100 &&
    dias.split("&").every((day) => days.test(day)) &&
    [hora_inicial, hora_final].every((v) => typeof v === "string" && time.test(v))
  );
}

async function validateEndpoints(conn, tenant, members) {
  if (!members.length) return;
  const [rows] = await conn.query(
    "SELECT endpoint_id FROM ramais WHERE tenant_id = ? AND endpoint_id IN (?) ORDER BY endpoint_id FOR UPDATE",
    [tenant, members],
  );
  const found = new Set(rows.map((row) => row.endpoint_id));
  if (members.some((id) => !found.has(id))) {
    throw Object.assign(new Error("Ramal inválido para este cliente."), { status: 400 });
  }
}

// The parent lock serializes edits, including empty collections with no rows to lock.
function scheduleHandler(pool, kind, audit) {
  const create = kind === "create";
  const remove = kind === "delete";
  const membersOnly = kind === "members";
  const operation = membersOnly ? "update" : kind;
  return async (req, res) => {
    const tenant = req.tenantId;
    if (req.authType !== "user" || !req.userId || !Number.isSafeInteger(tenant) || tenant <= 0)
      return res.status(403).json({ error: "Acesso negado." });

    const body = req.body ?? {};
    const writesRule = create || kind === "update";
    if (writesRule && !validRule(body))
      return res.status(400).json({ error: "Confira nome, dias e horários da regra." });
    const target = writesRule ? `r${tenant}-${slugName(body.nome)}` : req.params.regra;
    const id = create ? target : req.params.regra;
    if (!target || target.length > 100)
      return res.status(400).json({ error: "Identificador da regra inválido." });

    const replace = !remove && (membersOnly || Object.hasOwn(body, "ramais"));
    const members = replace ? parseMembers(body.ramais) : [];
    if (!members)
      return res.status(400).json({ error: "Envie uma lista válida com até 1000 ramais." });

    let conn;
    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();
      const mutation = await prepareMutation(conn, req, "extension_schedule." + kind, id, {
        operation,
        specAction: "extension_schedule." + operation,
      });
      const oldId = mutation.before?.regra ?? id;
      const nextId = writesRule ? target : oldId;
      const previous = mutation.before?.membros ?? "[]";
      const expected = replace ? JSON.stringify(members) : previous;
      if (!remove) await validateEndpoints(conn, tenant, replace ? members : JSON.parse(previous));

      const values = [nextId, body.nome, body.dias, body.hora_inicial, body.hora_final];
      if (create) {
        await conn.query(
          "INSERT INTO regra_horario_ramais (regra,nome,dias,hora_inicial,hora_final,tenant_id) VALUES (?,?,?,?,?,?)",
          [...values, tenant],
        );
      } else if (writesRule) {
        await conn.query(
          "UPDATE regra_horario_ramais SET regra=?,nome=?,dias=?,hora_inicial=?,hora_final=? WHERE tenant_id=? AND regra=?",
          [...values, tenant, oldId],
        );
      }

      if (remove || previous !== expected) {
        if (!create)
          await conn.query("DELETE FROM ramais_grupo_horario WHERE tenant_id=? AND regra=?", [
            tenant,
            oldId,
          ]);
        if (!remove && members.length)
          await conn.query("INSERT INTO ramais_grupo_horario (regra,tenant_id,ramal) VALUES ?", [
            members.map((member) => [nextId, tenant, member]),
          ]);
      } else if (oldId !== nextId) {
        await conn.query("UPDATE ramais_grupo_horario SET regra=? WHERE tenant_id=? AND regra=?", [
          nextId,
          tenant,
          oldId,
        ]);
      }

      if (remove) {
        await conn.query("DELETE FROM regra_horario_ramais WHERE tenant_id=? AND regra=?", [
          tenant,
          oldId,
        ]);
      } else {
        mutation.context.expectedMembers = expected;
      }
      await commitMutation(conn, req, res, mutation, { newId: nextId, audit });
      return res.json(create ? { ok: true, regra: nextId } : { ok: true });
    } catch (err) {
      if (conn) await conn.rollback().catch(() => {});
      if (err.code === "ER_DUP_ENTRY")
        return res.status(409).json({ error: "Regra ou vínculo já existente." });
      if ([400, 404, 409].includes(err.status))
        return res.status(err.status).json({ error: err.message });
      return res.status(500).json({ error: "Falha ao salvar a regra de horário." });
    } finally {
      conn?.release();
    }
  };
}

module.exports = { scheduleHandler };
