const { prepareMutation, commitMutation } = require("../services/audit-transaction");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");

router.get("/blacklist", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  try {
    const [rows] = await pool.query(
      `SELECT regra, tipo, destino, ativo, motivo, data_hora_desbloqueio
         FROM blacklist WHERE tenant_id = ? ORDER BY created_at ASC`,
      [tenant],
    );
    res.json({ blacklist: rows.map((r) => ({ ...r, ativo: !!r.ativo })) });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

router.post("/blacklist", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const { regra, tipo, destino, motivo, data_hora_desbloqueio } = req.body || {};
  if (!regra || !tipo || !destino || !data_hora_desbloqueio) {
    return res
      .status(400)
      .json({ error: "regra, tipo, destino e data_hora_desbloqueio obrigatórios" });
  }
  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const [r] = await conn.query(
      `INSERT INTO blacklist (tenant_id, regra, tipo, destino, ativo, motivo, data_hora_desbloqueio)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
      [tenant, regra, tipo, destino, motivo || null, data_hora_desbloqueio],
    );
    const mutation = await prepareMutation(conn, req, "tenant_blacklist.create", destino, {
      operation: "create",
      context: { regra: regra, tipo: tipo },
    });
    await commitMutation(conn, req, res, mutation, { status: 200 });
    committed = true;
    res.json({ ok: true, destino });
  } catch (e) {
    res.status(e.status || 500).json({ error: String(e.message || e) });
  } finally {
    if (!committed) await conn.rollback();
    conn.release();
  }
});

router.put("/blacklist/:destino/:regra/:tipo", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const destinoAtual = req.params.destino;
  const regraAtual = req.params.regra;
  const tipoAtual = req.params.tipo;
  if (!destinoAtual || !regraAtual || !tipoAtual)
    return res.status(400).json({ error: "regra, tipo, destino obrigatórios" });
  const { regra, tipo, destino, motivo, data_hora_desbloqueio, ativo } = req.body || {};
  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "tenant_blacklist.update", destinoAtual, {
      operation: "update",
      context: { regra: regraAtual, tipo: tipoAtual },
    });
    const [b] = await conn.query(
      `SELECT * FROM blacklist
       WHERE destino = ? AND tenant_id = ? AND regra = ? AND tipo = ?`,
      [destinoAtual, tenant, regraAtual, tipoAtual],
    );

    if (!b.length) return res.status(404).json({ error: "Regra de blacklist não encontrada." });

    const sets = [];
    const vals = [];

    if (regra !== undefined) {
      sets.push("regra = ?");
      vals.push(regra);
    }
    if (tipo !== undefined) {
      sets.push("tipo = ?");
      vals.push(tipo);
    }
    if (destino !== undefined) {
      sets.push("destino = ?");
      vals.push(destino);
    }
    if (motivo !== undefined) {
      sets.push("motivo = ?");
      vals.push(motivo);
    }
    if (data_hora_desbloqueio !== undefined) {
      sets.push("data_hora_desbloqueio = ?");
      vals.push(data_hora_desbloqueio);
    }
    if (ativo !== undefined) {
      sets.push("ativo = ?");
      vals.push(ativo);
    }
    if (!sets.length) {
      await commitMutation(conn, req, res, mutation, {
        newId: destino ?? destinoAtual,
        context: { regra: regra ?? regraAtual, tipo: tipo ?? tipoAtual },
      });
      committed = true;
      return res.json({ ok: true });
    }

    await conn.query(
      `UPDATE blacklist
        SET ${sets.join(", ")}
      WHERE destino = ?
        AND tenant_id = ?
        AND regra = ?
        AND tipo = ?`,
      [...vals, destinoAtual, tenant, regraAtual, tipoAtual],
    );

    await commitMutation(conn, req, res, mutation, {
      newId: destino ?? destinoAtual,
      context: { regra: regra ?? regraAtual, tipo: tipo ?? tipoAtual },
    });
    committed = true;
    res.json({ ok: true });
  } catch (e) {
    res.status(e.status || 500).json({ error: String(e.message || e) });
  } finally {
    if (!committed) await conn.rollback();
    conn.release();
  }
});

router.delete("/blacklist/:destino/:regra/:tipo", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const destino = req.params.destino;
  const regra = req.params.regra;
  const tipo = req.params.tipo;
  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "tenant_blacklist.delete", destino, {
      operation: "delete",
      context: { regra: regra, tipo: tipo },
    });
    await conn.query(
      `DELETE FROM blacklist WHERE destino = ? AND tenant_id = ? AND regra = ? AND tipo = ?`,
      [destino, tenant, regra, tipo],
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

module.exports = router;
