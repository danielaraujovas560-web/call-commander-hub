const router=require("express").Router();
const {requireAdmin}=require("../middleware/admin");
const audit=require("../services/admin-audit-instance");
router.get("/admin/audit",(req,res,next)=>{if(req.authType!=="user"||!req.userId)return res.status(403).json({error:"Acesso negado."});next();},requireAdmin,async(req,res)=>{
 res.set("Cache-Control","no-store");try{res.json(await audit.list(req.query));}catch{res.status(503).json({error:"Auditoria indisponível ou filtros inválidos."});}
});
router.get("/admin/audit/status",(req,res,next)=>{if(req.authType!=="user"||!req.userId)return res.status(403).json({error:"Acesso negado."});next();},requireAdmin,(req,res)=>{res.set("Cache-Control","no-store");res.json(audit.snapshot());});
router.get("/admin/audit/export",(req,res,next)=>{if(req.authType!=="user"||!req.userId)return res.status(403).json({error:"Acesso negado."});next();},requireAdmin,async(req,res)=>{
 res.set("Cache-Control","no-store");
 try{res.json(await require("../services/audit-export").exportAudit(audit,req.query,req.query.format));}
 catch(e){res.status([400,422,429].includes(e.status)?e.status:503).json({error:[400,422,429].includes(e.status)?e.message:"Exportação indisponível ou filtros inválidos."});}
});
const retention=require("../services/audit-retention-instance");
const userOnly=(req,res,next)=>req.authType==="user"&&req.userId?next():res.status(403).json({error:"Acesso negado."});
router.get("/admin/audit/retention",userOnly,requireAdmin,async(req,res)=>{res.set("Cache-Control","no-store");try{res.json(await retention.status());}catch{res.status(503).json({error:"Política indisponível."});}});
router.put("/admin/audit/retention",userOnly,requireAdmin,async(req,res)=>{res.set("Cache-Control","no-store");try{res.json(await retention.save(req,res));}catch(e){res.status(e.status===400?400:503).json({error:e.status===400?e.message:"Não foi possível salvar a política."});}});
module.exports=router;
