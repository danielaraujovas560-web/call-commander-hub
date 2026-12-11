const test=require("node:test"),assert=require("node:assert/strict"),{EventEmitter}=require("node:events");
const {createAudit,normalize}=require("./admin-audit"),{match,auditMiddleware}=require("../middleware/admin-audit");
test("audit stores only allowlisted metadata, never credentials or raw request",()=>{
 const e=normalize({action:"config.update",actorId:"admin-1",actorRole:"admin",status:200,password:"secret",payload:{token:"secret"},changes:{key:"modulos.ia",before:"false",after:"true",secret:"secret"}});
 assert.deepEqual(e.changes,{key:"modulos.ia",before:"false",after:"true"});assert.ok(!JSON.stringify(e).includes("secret"));
 assert.equal(normalize({action:"config.update",status:200,changes:{key:"diagnostico.notificacoes",before:"secret",after:"secret"}}).changes,null);
 assert.throws(()=>normalize({action:"fake",status:200}));
});
test("route allowlist excludes reads and arbitrary paths, records actual HTTP outcome",async()=>{
 assert.equal(match("GET","/admin/users"),null);assert.equal(match("POST","/audit-log"),null);assert.equal(match("PUT","/admin/users/u-1").action,"users.update");
 const events=[],middleware=auditMiddleware({record:async e=>events.push(e)}),res=new EventEmitter();res.statusCode=403;res.locals={adminAudit:{changes:{key:"modulos.ia",before:"true",after:"false"}}};
 middleware({method:"PUT",path:"/config-geral/modulos.ia",authType:"user",userId:"u-1",role:"cliente",body:{password:"secret"}},res,()=>{});res.emit("finish");
 assert.equal(events[0].status,403);assert.equal(events[0].actorId,"u-1");assert.equal(events[0].changes,null);assert.ok(!JSON.stringify(events).includes("secret"));
});
test("DEV table isolated, prepared insert and bounded query",async()=>{
 const calls=[],pool={query:async(sql,args)=>{calls.push([sql,args]);return sql.includes("COUNT(*)")?[[{total:1}]]:sql.startsWith("SELECT")?[[{id:"x",changes_json:null}]]:[{}];}};
 const audit=createAudit({pool,dev:true});assert.equal(await audit.record({action:"auth.login",status:401}),true);
 const result=await audit.list({limit:999,page:2,days:7,action:"auth.login"});assert.equal(result.limit,100);assert.equal(result.total,1);assert.equal(result.status.environment,"dev");assert.ok(calls.every(([sql])=>sql.includes("audit_admin_events_dev")));assert.ok(calls.at(-1)[1].includes("auth.login"));
});
test("database failure is isolated from operation",async()=>{const audit=createAudit({pool:{query:async()=>{throw Error("database down");}},dev:true});assert.equal(await audit.record({action:"auth.login",status:200}),false);assert.equal(audit.snapshot().failed,1);});
