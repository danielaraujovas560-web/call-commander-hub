// Explicit allowlist: no raw URLs, headers, request bodies, or response payloads are persisted.
const tenantRules=require("../services/tenant-audit-rules").rules;
const rules=[
 ["POST",/^\/admin\/users\/?$/,"users.create"],
 ["PUT",/^\/admin\/users\/([^/]+)\/?$/,"users.update"],
 ["POST",/^\/admin\/users\/([^/]+)\/delete\/?$/,"users.delete"],
 ["POST",/^\/admin\/users\/([^/]+)\/role\/?$/,"users.role"],
 ["POST",/^\/admin\/tenant-links\/?$/,"tenants.link"],
 ["DELETE",/^\/admin\/tenant-links\/?$/,"tenants.unlink"],
 ["POST",/^\/clientes\/?$/,"clients.create"],
 ["PUT",/^\/clientes\/([^/]+)\/?$/,"clients.update"],
 ["PUT",/^\/clientes\/([^/]+)\/configuracoes\/?$/,"clients.limits"],
 ["DELETE",/^\/clientes\/([^/]+)\/?$/,"clients.delete"],
 ["PUT",/^\/config-geral\/([^/]+)\/?$/,"config.update"],
 ["POST",/^\/firewall\/?$/,"firewall.create"],
 ["DELETE",/^\/firewall\/([^/]+)\/?$/,"firewall.delete"],
 ["POST",/^\/admin\/diagnostics\/alerts\/([^/]+)\/ack\/?$/,"diagnostics.ack"],
 ["PUT",/^\/admin\/diagnostics\/notification-settings\/?$/,"notifications.configure"],
 ["POST",/^\/admin\/diagnostics\/notifications\/test\/?$/,"notifications.test"],
 ["POST",/^\/admin\/diagnostics\/notification-baileys\/connect\/?$/,"notifications.connect"],
 ["POST",/^\/admin\/diagnostics\/notification-baileys\/disconnect\/?$/,"notifications.disconnect"],
];
function matchTenant(method,path){for(const [verb,pattern,action] of tenantRules){if(method!==verb)continue;const found=pattern.exec(path);if(found)return {action,resourceId:found[1]||null,tenantScoped:true};}return null;}
function match(method,path){
 for(const [verb,pattern,action] of rules){if(method!==verb)continue;const found=pattern.exec(path);if(found)return {action,resourceId:found[1]||null};}return matchTenant(method,path);
}
function auditMiddleware(audit){
 return (req,res,next)=>{
  if(req.authType!=="user"||!req.userId)return next();
  const matched=match(req.method,req.path);if(!matched)return next();
  res.once("finish",()=>{
   const detail=res.locals.adminAudit||{};
   void audit.record({...matched,actorId:req.userId,actorRole:req.role,status:res.statusCode,resourceId:detail.resourceId??matched.resourceId,tenantId:matched.tenantScoped?(Number.isSafeInteger(Number(req.tenantId))&&Number(req.tenantId)>0?Number(req.tenantId):null):detail.tenantId??null,changes:res.statusCode>=200&&res.statusCode<300?detail.changes:null}).catch(()=>{});
  });
  next();
 };
}
module.exports={auditMiddleware,match};
