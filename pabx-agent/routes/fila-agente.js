const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const ami = require("../ami.js");
const { memberHandler } = require("../services/queue-member");

router.get("/filas/:name/agentes", async (req, res) => {
  if (req.authType !== "user" || !req.userId || !req.tenantId)
    return res.status(403).json({ error: "Acesso negado." });
  const tenant = String(req.tenantId);
  const filaName = req.params.name;
  try {
    const [filaRows] = await pool.query(
      `SELECT name, display_name, description, gravacao, ativo
         FROM filas WHERE tenant_id = ? AND name = ? LIMIT 1`,
      [tenant, filaName],
    );
    if (filaRows.length === 0) return res.status(404).json({ error: "Fila não encontrada" });
    const fila = filaRows[0];

    const [agentes] = await pool.query(
      `SELECT id, interface, penalty, membername, ramal
         FROM filas_agentes
        WHERE tenant_id = ? AND queue = ?
        ORDER BY penalty, id`,
      [tenant, fila.name],
    );

    const [queueRows] = await pool.query(
      `SELECT * FROM queues WHERE tenant_id = ? AND name = ? LIMIT 1`,
      [String(tenant), fila.name],
    );

    res.json({
      fila: { ...fila, ativo: !!fila.ativo },
      agentes,
      queue: queueRows[0] ?? null,
    });
  } catch (e) {
    res.status(500).json({ error: "Falha ao consultar agentes." });
  }
});

router.post("/filas/:name/agentes", memberHandler(pool, ami, "create"));
router.delete("/filas/agentes/:id", memberHandler(pool, ami, "delete"));
router.put("/filas/agentes/:id", memberHandler(pool, ami, "update"));

module.exports = router;
