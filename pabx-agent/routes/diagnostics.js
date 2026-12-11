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

const admin=(req,res,next)=>{if(req.authType!=="user"||!req.userId)return res.status(403).json({error:"Acesso negado."});next();};
const manager=()=>require("../services/diagnostics");
router.get("/admin/diagnostics/notification-settings",admin,requireAdmin,(req,res)=>{res.set("Cache-Control","no-store");try{const svc=manager().notificationService;res.json({...svc.settings(),baileysStatus:svc.baileyState()});}catch{res.status(503).json({error:"Configurações indisponíveis."});}});
router.put("/admin/diagnostics/notification-settings",admin,requireAdmin,(req,res)=>{res.set("Cache-Control","no-store");try{const {notificationService:svc,alertMonitor}=manager();const saved=svc.save(req.body);if(saved.monitorEnabled)alertMonitor.start();else alertMonitor.stop();res.json(saved);}catch(e){res.status(400).json({error:String(e.message||e)});}});
router.get("/admin/diagnostics/notifications",admin,requireAdmin,(req,res)=>{res.set("Cache-Control","no-store");try{const svc=manager().notificationService;res.json({...svc.inbox(req.userId),deliveries:svc.history()});}catch{res.status(503).json({error:"Notificações indisponíveis."});}});
router.post("/admin/diagnostics/notifications/:id/read",admin,requireAdmin,(req,res)=>{res.set("Cache-Control","no-store");if(!/^[0-9a-f-]{36}$/i.test(req.params.id))return res.status(400).json({error:"ID inválido."});res.status(manager().notificationService.markRead(req.params.id,req.userId)?200:404).json({ok:true});});
router.post("/admin/diagnostics/notifications/test",admin,requireAdmin,async(req,res)=>{res.set("Cache-Control","no-store");try{const result=await manager().notificationService.testChannel(req.body?.channel);res.json(result);}catch(e){res.status(400).json({error:String(e.message||e).slice(0,160)});}});
router.post("/admin/diagnostics/notification-baileys/connect",admin,requireAdmin,async(req,res)=>{res.set("Cache-Control","no-store");try{res.json(await manager().notificationService.connect());}catch{res.status(503).json({error:"Baileys indisponível."});}});
router.post("/admin/diagnostics/notification-baileys/disconnect",admin,requireAdmin,async(req,res)=>{res.set("Cache-Control","no-store");try{res.json(await manager().notificationService.disconnect());}catch{res.status(503).json({error:"Baileys indisponível."});}});

module.exports = router;
