const express = require("express");
const { scheduleHandler } = require("../services/extension-schedule");
const router = express.Router();
const pool = require("../config/db");

router.get("/horario-ramais", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant || req.authType !== "user" || !req.userId)
    return res.status(403).json({ error: "Acesso negado." });
  try {
    const [regras] = await pool.query(
      `SELECT regra, nome, dias, hora_inicial, hora_final
         FROM regra_horario_ramais WHERE tenant_id = ? ORDER BY nome`,
      [tenant],
    );
    // count members
    for (const r of regras) {
      const [[c]] = await pool.query(
        `SELECT COUNT(*) AS n FROM ramais_grupo_horario WHERE tenant_id = ? AND regra = ?`,
        [tenant, r.regra],
      );
      r.membros = Number(c.n) || 0;
    }
    res.json({ regras });
  } catch (e) {
    res.status(500).json({ error: "Falha ao consultar horários." });
  }
});

router.post("/horario-ramais", scheduleHandler(pool, "create"));
router.put("/horario-ramais/:regra", scheduleHandler(pool, "update"));
router.delete("/horario-ramais/:regra", scheduleHandler(pool, "delete"));

module.exports = router;
