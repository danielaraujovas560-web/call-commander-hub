const express = require("express");
const { scheduleHandler } = require("../services/extension-schedule");
const router = express.Router();
const pool = require("../config/db");

router.get("/horario-ramais/:regra/membros", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant || req.authType !== "user" || !req.userId)
    return res.status(403).json({ error: "Acesso negado." });
  try {
    const [parents] = await pool.query(
      "SELECT regra FROM regra_horario_ramais WHERE tenant_id=? AND regra=?",
      [tenant, req.params.regra],
    );
    if (!parents.length) return res.status(404).json({ error: "Regra não encontrada." });
    const [rows] = await pool.query(
      `SELECT g.regra, r.ramal, r.endpoint_id, r.nome
         FROM ramais_grupo_horario g
         LEFT JOIN ramais r ON r.endpoint_id = g.ramal AND r.tenant_id = g.tenant_id
        WHERE g.tenant_id = ? AND g.regra = ?
        ORDER BY r.nome`,
      [tenant, req.params.regra],
    );
    res.json({ membros: rows });
  } catch (e) {
    res.status(500).json({ error: "Falha ao consultar os membros." });
  }
});

router.put("/horario-ramais/:regra/membros", scheduleHandler(pool, "members"));

module.exports = router;
