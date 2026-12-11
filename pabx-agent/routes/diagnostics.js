const router = require("express").Router();
const { requireAdmin } = require("../middleware/admin");
const {enabled,simulate}=require("../services/diagnostics/simulation");
const { getPage } = require("../services/diagnostics");

router.get("/admin/diagnostics", (req, res, next) => {
  if (req.authType !== "user" || !req.userId) return res.status(403).json({ error: "Acesso negado." });
  next();
}, requireAdmin, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    if(req.query.simulation==="true"){
      if(!enabled()) return res.status(403).json({error:"Simulação desativada."});
      return res.json(simulate(req.query));
    }
    res.json({...await getPage(req.query),simulationEnabled:enabled()});
  }
  catch { res.status(503).json({ error: "Diagnóstico indisponível." }); }
});

module.exports = router;
