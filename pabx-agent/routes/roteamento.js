const { prepareMutation, commitMutation } = require("../services/audit-transaction");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");

async function validarIntegracaoTenant(integracaoId, tenantId) {
  if (integracaoId === null || integracaoId === undefined || integracaoId === "") {
    return null;
  }
  const id = Number(integracaoId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw Object.assign(new Error("integracao_id inválido"), { status: 400 });
  }
  const [rows] = await pool.query(
    `SELECT id FROM integracoes WHERE id = ? AND tenant_id = ? LIMIT 1`,
    [id, tenantId],
  );
  if (!rows.length) {
    throw Object.assign(new Error("Integração não encontrada para este cliente"), { status: 404 });
  }
  return id;
}

router.get("/roteamento", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  try {
    const [rows] = await pool.query(
      `SELECT numero, integracao_id, tipo_destino, destino, descricao
         FROM roteamento
        WHERE tenant_id = ?
        ORDER BY created_at ASC`,
      [tenant],
    );
    res.json({ roteamento: rows });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

router.post("/roteamento", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const { numero, integracao_id, tipo_destino, destino, descricao } = req.body || {};
  if (!numero || !tipo_destino || !destino) {
    return res.status(400).json({ error: "numero, tipo_destino e destino obrigatórios" });
  }
  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const tipo = String(tipo_destino).toUpperCase();
    const validIntegracaoId = await validarIntegracaoTenant(integracao_id, tenant);

    await conn.query(
      `INSERT INTO roteamento (numero, integracao_id, tenant_id, tipo_destino, destino, descricao)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [numero, validIntegracaoId, tenant, tipo, destino, descricao ?? null],
    );
    const mutation = await prepareMutation(conn, req, "routing.create", numero, {
      operation: "create",
    });
    await commitMutation(conn, req, res, mutation, { status: 200 });
    committed = true;
    res.json({ ok: true, numero });
  } catch (e) {
    if (e.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ error: "Número já possui roteamento (edite)." });
    }
    res.status(e.status || 500).json({ error: String(e.message || e) });
  } finally {
    if (!committed) await conn.rollback();
    conn.release();
  }
});

router.put("/roteamento/:numero", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const numeroAtual = req.params.numero;
  const { numero, integracao_id, tipo_destino, destino, descricao } = req.body || {};
  const sets = [];
  const vals = [];
  const tipo = tipo_destino !== undefined ? String(tipo_destino).toUpperCase() : undefined;

  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "routing.update", numeroAtual, {
      operation: "update",
    });
    if (numero !== undefined && numero !== numeroAtual) {
      const [dup] = await conn.query(
        `SELECT numero FROM roteamento WHERE numero = ? AND tenant_id = ?`,
        [numero, tenant],
      );
      if (dup.length) {
        return res.status(409).json({ error: "O novo número já possui roteamento." });
      }
      sets.push("numero = ?");
      vals.push(numero);
    }

    if (integracao_id !== undefined) {
      const validIntegracaoId = await validarIntegracaoTenant(integracao_id, tenant);
      sets.push("integracao_id = ?");
      vals.push(validIntegracaoId);
    }

    if (tipo !== undefined) {
      sets.push("tipo_destino = ?");
      vals.push(tipo);
    }

    if (destino !== undefined) {
      sets.push("destino = ?");
      vals.push(destino);
    }

    if (descricao !== undefined) {
      sets.push("descricao = ?");
      vals.push(descricao);
    }

    if (!sets.length) {
      await commitMutation(conn, req, res, mutation, { newId: numero ?? numeroAtual });
      committed = true;
      return res.json({ ok: true });
    }

    const [result] = await conn.query(
      `UPDATE roteamento
       SET ${sets.join(", ")}
       WHERE numero = ? AND tenant_id = ?`,
      [...vals, numeroAtual, tenant],
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        error: "Roteamento não encontrado ou nenhuma linha correspondente.",
      });
    }

    await commitMutation(conn, req, res, mutation, { newId: numero ?? numeroAtual });
    committed = true;
    return res.json({
      ok: true,
      affectedRows: result.affectedRows,
      changedRows: result.changedRows,
    });
  } catch (e) {
    console.error("[ROTEAMENTO][PUT]", e);
    return res.status(e.status || 500).json({
      error: String(e.message || e),
    });
  } finally {
    if (!committed) await conn.rollback();
    conn.release();
  }
});

router.delete("/roteamento/:numero", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "routing.delete", req.params.numero, {
      operation: "delete",
    });
    await conn.query(`DELETE FROM roteamento WHERE numero = ? AND tenant_id = ?`, [
      req.params.numero,
      tenant,
    ]);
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
