const router=require("express").Router();
const {requireAdmin}=require("../middleware/admin");
const audit=require("../services/admin-audit-instance");
router.get("/admin/audit",(req,res,next)=>{if(req.authType!=="user"||!req.userId)return res.status(403).json({error:"Acesso negado."});next();},requireAdmin,async(req,res)=>{
 res.set("Cache-Control","no-store");try{res.json(await audit.list(req.query));}catch{res.status(503).json({error:"Auditoria indisponível ou filtros inválidos."});}
});
router.get("/admin/audit/status",(req,res,next)=>{if(req.authType!=="user"||!req.userId)return res.status(403).json({error:"Acesso negado."});next();},requireAdmin,(req,res)=>{res.set("Cache-Control","no-store");res.json(audit.snapshot());});
module.exports=router;
