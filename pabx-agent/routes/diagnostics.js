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

router.post("/admin/diagnostics/alerts/:id/ack", (req,res,next)=>{
 if(req.authType!=="user"||!req.userId)return res.status(403).json({error:"Acesso negado."});next();
},requireAdmin,(req,res)=>{
 res.set("Cache-Control","no-store");
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({error:"ID inválido."});
 const monitor=require("../services/diagnostics").alertMonitor;
 if(!monitor.acknowledge(id,req.userId))return res.status(404).json({error:"Incidente ativo não encontrado."});
 res.json({ok:true,persistence:monitor.snapshot().persistence});
});
router.get("/admin/diagnostics/alert-simulation",(req,res,next)=>{if(req.authType!=="user"||!req.userId)return res.status(403).json({error:"Acesso negado."});next();},requireAdmin,(req,res)=>{res.set("Cache-Control","no-store");if(!enabled())return res.status(403).json({error:"Simulação desativada."});try{res.json(require("../services/diagnostics/alert-simulation").runScenario());}catch{res.status(503).json({error:"Simulação indisponível."});}});
module.exports = router;
