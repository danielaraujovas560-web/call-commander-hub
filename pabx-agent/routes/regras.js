const { panelUser } = require("../services/audited-write");
const {
  prepareMutation,
  commitMutation,
  stageMutation,
  finishMutations,
} = require("../services/audit-transaction");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const { REGRAS_PREDEFINIDAS } = require("../utils/regras-dialplan");

router.get("/regras", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return res.status(400).json({ error: "TenantId é obrigatório" });
  try {
    const [rows] = await pool.query(
      `SELECT rt.id, rt.tronco_identifier, t.nome AS tronco_nome, rt.nome AS regra_nome, rt.tipo, rt.tipo_ligacao,
              rt.codigo_csp, rt.expressao, rt.expressao_transformada, rt.prioridade
         FROM regras_troncos rt LEFT JOIN troncos t
        ON rt.tronco_identifier = t.tronco_pjsip AND rt.tenant_id = t.tenant_id
        WHERE rt.tenant_id = ? ORDER BY rt.created_at`,
      [tenant],
    );
    res.json({ regras: rows });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

async function lockTrunk(conn, tenant, name) {
  if (typeof name !== "string" || !name.trim())
    throw Object.assign(Error("Tronco inválido."), { status: 400 });
  const [rows] = await conn.query(
    "SELECT tronco_pjsip FROM troncos WHERE tenant_id=? AND tronco_pjsip=? FOR UPDATE",
    [tenant, name],
  );
  if (!rows.length) throw Object.assign(Error("Tronco não encontrado."), { status: 404 });
}

router.post("/regras", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const {
    tronco_identifier,
    regra_nome,
    tipo,
    tipo_ligacao,
    codigo_csp,
    expressao,
    expressao_transformada,
    prioridade,
  } = req.body || {};
  if (
    !tronco_identifier ||
    !regra_nome ||
    !tipo ||
    !tipo_ligacao ||
    !expressao ||
    !expressao_transformada
  ) {
    return res.status(400).json({
      error:
        "tronco_identifier, tronco_nome, regra_nome, tipo, tipo_ligacao, expressao e expressao_transformada obrigatórios",
    });
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await lockTrunk(conn, tenant, tronco_identifier);
    const [rows] = await conn.query(
      `INSERT INTO regras_troncos (tenant_id, tronco_identifier, nome, tipo, tipo_ligacao, codigo_csp, expressao, expressao_transformada, prioridade)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tenant,
        tronco_identifier,
        regra_nome,
        tipo,
        tipo_ligacao,
        codigo_csp,
        expressao,
        expressao_transformada,
        prioridade,
      ],
    );
    const mutation = await prepareMutation(conn, req, "rules.create", rows.insertId, {
      operation: "create",
    });
    await commitMutation(conn, req, res, mutation);
    res.json({ ok: true, regras: rows });
  } catch (e) {
    await conn.rollback();
    res.status(e.status || 500).json({ error: e.status ? e.message : "Falha ao cadastrar regra." });
  } finally {
    conn.release();
  }
});

router.post("/regras/predefinidas", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  const { tronco_identifier, tipo } = req.body || {};

  if (!tenant || !tronco_identifier || !tipo) {
    return res.status(400).json({
      error: "Tenant, tronco e tipo são obrigatórios",
    });
  }

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    await lockTrunk(conn, tenant, tronco_identifier);
    const regras = REGRAS_PREDEFINIDAS[tipo];

    if (!Array.isArray(regras) || !regras.length) {
      await conn.rollback();
      return res.status(400).json({
        error: "Não existem regras predefinidas para este tipo de tronco",
      });
    }

    // Evita cadastrar o mesmo conjunto várias vezes.
    const [existentes] = await conn.query(
      `SELECT COUNT(*) AS total
       FROM regras_troncos
       WHERE tenant_id = ? AND tronco_identifier = ? AND tipo = ?`,
      [tenant, tronco_identifier, tipo],
    );

    if (existentes[0].total > 0) {
      await conn.rollback();
      return res.status(409).json({
        error: `Este tronco já possui regras do tipo ${tipo}. Exclua-as antes de gerar as predefinidas.`,
      });
    }

    for (const regra of regras) {
      const [created] = await conn.query(
        `INSERT INTO regras_troncos (
          tenant_id,
          tronco_identifier,
          nome,
          tipo,
          tipo_ligacao,
          codigo_csp,
          expressao,
          expressao_transformada,
          prioridade
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenant,
          tronco_identifier,
          regra.nome,
          tipo,
          regra.tipo_ligacao,
          regra.codigo_csp ?? null,
          regra.expressao,
          regra.expressao_transformada,
          regra.prioridade,
        ],
      );
      const mutation = await prepareMutation(conn, req, "rules.predefined", created.insertId, {
        operation: "create",
        specAction: "rules.create",
      });
      await stageMutation(conn, req, mutation, { status: 201 });
    }

    await finishMutations(conn, req, res, regras.length);

    return res.status(201).json({
      ok: true,
      total: regras.length,
      tipo: tipo,
      tronco_identifier,
    });
  } catch (error) {
    await conn.rollback();

    return res.status(error.status || 500).json({
      error: error.status ? error.message : "Falha ao cadastrar regras.",
    });
  } finally {
    conn.release();
  }
});

router.put("/regras/:id", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return res.status(400).json({ error: "TenantId é obrigatório" });
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: "id é obrigatório" });
  const {
    regra_nome,
    tipo,
    tipo_ligacao,
    codigo_csp,
    expressao,
    expressao_transformada,
    prioridade,
  } = req.body || {};
  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "rules.update", id, { operation: "update" });
    const [rows] = await conn.query(
      `UPDATE regras_troncos SET nome = ?, tipo = ?, tipo_ligacao = ?, codigo_csp = ?, expressao = ?, expressao_transformada = ?, prioridade = ?
       WHERE id = ? AND tenant_id = ?`,
      [
        regra_nome,
        tipo,
        tipo_ligacao,
        codigo_csp,
        expressao,
        expressao_transformada,
        prioridade,
        id,
        tenant,
      ],
    );
    await commitMutation(conn, req, res, mutation);
    committed = true;
    res.json({ ok: true });
  } catch (e) {
    res.status(e.status || 500).json({ error: String(e.message || e) });
  } finally {
    if (!committed) await conn.rollback();
    conn.release();
  }
});

router.delete("/regras/lote", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return res.status(401).json({ error: "Tenant não identificado" });
  const { regras_ids, tronco_identifier, tipo } = req.body || {};
  if (!Array.isArray(regras_ids) || regras_ids.length === 0)
    return res.status(400).json({ error: "Informe ao menos uma regra" });

  const regras = [...new Set(regras_ids.map((id) => String(id).trim()).filter(Boolean))];
  if (!regras.length || regras.length > 1000)
    return res.status(400).json({ error: "Informe de 1 a 1000 regras." });

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    let quantidade = 0;

    for (const regrasId of regras) {
      const mutation = await prepareMutation(conn, req, "rules.bulk_delete", regrasId, {
        operation: "delete",
        specAction: "rules.delete",
      });
      const [resultRegras] = await conn.query(
        `DELETE FROM regras_troncos WHERE id = ? AND tenant_id = ? AND tronco_identifier = ? AND tipo = ? `,
        [regrasId, tenant, tronco_identifier, tipo],
      );

      if (resultRegras.affectedRows !== 1)
        throw Object.assign(Error("Regra não encontrada no tronco e tipo informados."), {
          status: 404,
        });
      await stageMutation(conn, req, mutation);
      quantidade++;
    }

    await finishMutations(conn, req, res, quantidade);

    return res.json({
      ok: true,
      quantidade,
      regras_ids: regras,
    });
  } catch (e) {
    await conn.rollback();

    console.log("Falhou o delete em lote");
    console.error("❌ Erro ao apagar regras em lote:", e);

    return res.status(e.status || 500).json({
      error: String(e.message || e),
    });
  } finally {
    conn.release();
  }
});

router.delete("/regras/:id", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return res.status(400).json({ error: "TenantId é obrigatório" });
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: "id é obrigatório" });
  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "rules.delete", id, { operation: "delete" });
    const [rows] = await conn.query(`DELETE FROM regras_troncos WHERE id = ? AND tenant_id = ?`, [
      id,
      tenant,
    ]);

    if (rows.affectedRows === 0) return res.status(404).json({ error: "Regra não encontrada" });
    await commitMutation(conn, req, res, mutation);
    committed = true;
    res.json({ ok: true });
  } catch (e) {
    res.status(e.status || 500).json({ error: String(e.message || e) });
  } finally {
    if (!committed) await conn.rollback();
    conn.release();
  }
});

module.exports = router;
