const { origin } = require("../services/audit-origin");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const { requireAdmin } = require("../middleware/admin");

router.get("/config-geral", async (req, res) => {
  try {
    const { chaves } = req.query;

    // Consulta geral
    if (!chaves) {
      const [rows] = await pool.query(`
        SELECT id, chave, valor, tipo, descricao
        FROM config_geral
        WHERE chave NOT LIKE 'diagnostico.notificacoes%' AND chave NOT LIKE 'diagnostico.alertas.limites%'
        ORDER BY id
      `);
      return res.json(rows);
    }

    // Consulta específica
    const lista = String(chaves)
      .split(",")
      .map((chave) => chave.trim())
      .filter(Boolean);

    if (!lista.length) {
      return res.json([]);
    }
    const placeholders = lista.map(() => "?").join(",");
    const [rows] = await pool.query(
      `SELECT id, chave, valor, tipo, descricao FROM config_geral WHERE chave IN (${placeholders}) AND chave NOT LIKE 'diagnostico.notificacoes%' AND chave NOT LIKE 'diagnostico.alertas.limites%' ORDER BY id`,
      lista,
    );

    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

router.put("/config-geral/:chave", requireAdmin, async (req, res) => {
  const chave = req.params.chave;
  if (chave.startsWith("auditoria.retencao"))
    return res.status(403).json({ error: "Use as configurações de auditoria." });
  if (
    chave.startsWith("diagnostico.alertas.limites") ||
    chave.startsWith("diagnostico.notificacoes") ||
    chave.startsWith("modulos.diagnostico")
  )
    return res.status(403).json({ error: "Use as configurações administrativas de diagnóstico." });
  if (req.body?.valor === undefined || req.body.valor === null)
    return res.status(400).json({ error: "Informe o valor da configuração." });
  const valor = String(req.body.valor);
  try {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query("SELECT valor FROM config_geral WHERE chave=? FOR UPDATE", [
        chave,
      ]);
      if (!rows.length) {
        await conn.rollback();
        return res.status(404).json({ error: "Configuração não encontrada." });
      }
      await conn.query("UPDATE config_geral SET valor=? WHERE chave=?", [valor, chave]);
      const [after] = await conn.query("SELECT valor FROM config_geral WHERE chave=? FOR UPDATE", [
        chave,
      ]);
      if (after.length !== 1 || String(after[0].valor) !== valor) {
        await conn.rollback();
        return res
          .status(409)
          .json({ error: "Não foi possível confirmar a configuração gravada." });
      }
      const audit = require("../services/admin-audit-instance");
      const user = req.authType === "user" && req.userId;
      if (user)
        await audit.recordInTransaction(conn, {
          ...origin(req),
          action: "config.update",
          actorId: req.userId,
          actorRole: req.role,
          status: 200,
          resourceId: chave,
          confirmed: true,
          noChange: String(rows[0].valor) === String(after[0].valor),
          changes: { key: chave, before: rows[0].valor, after: after[0].valor },
        });
      await conn.commit();
      if (user) {
        audit.committed();
        res.locals.adminAudit = { auditCommitted: true };
      }
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

module.exports = router;
