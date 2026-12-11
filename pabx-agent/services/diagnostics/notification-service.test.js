const test=require("node:test"),assert=require("node:assert/strict");
const {createService}=require("./notification-service");
const {urlCheck,blocked}=require("./notification-http");
function fixture(){
 const saves=[],calls=[],changes=[];let stored={monitorEnabled:true,details:null};
 const repo={load:async()=>stored,save:async config=>{saves.push(structuredClone(config));stored={monitorEnabled:config.monitorEnabled,details:structuredClone(config)};}};
 const baileys={state:()=>({status:"disconnected",qrBase64:null,number:null}),connect:async()=>{},send:async()=>{},disconnect:async()=>{}};
 const service=createService({filename:":memory:",repository:repo,baileys,onMonitorChange:v=>changes.push(v),sender:async(...args)=>{calls.push(args);}});
 return {service,saves,calls,changes};
}
test("settings write to MariaDB repository and redact secrets from response",async()=>{
 const f=fixture();await f.service.start();
 const s=await f.service.save({monitorEnabled:false,notificationsEnabled:true,webhook:{enabled:true,url:"https://example.com/events",headers:{Authorization:"Bearer secret"}},telegram:{token:"123:secret",enabled:true,chats:"1234"}});
 assert.equal(s.monitorEnabled,false);assert.equal(s.webhook.headersConfigured,true);assert.deepEqual(s.webhook.headers,{});assert.equal(s.telegram.token,"");assert.equal(s.telegram.tokenConfigured,true);
 assert.equal(f.saves[0].telegram.token,"123:secret");assert.equal(f.saves[0].webhook.headers.Authorization,"Bearer secret");
 assert.ok(f.changes.includes(false));f.service.stop();
});
test("queues events to SQLite and retries only when enabled",async()=>{
 const f=fixture();await f.service.start();
 await f.service.save({notificationsEnabled:true,webhook:{enabled:true,url:"https://example.com/events"}});
 f.service.enqueue([{type:"opened",incident:{label:"CPU simulada em teste isolado",severity:"warning",value:85}}]);
 assert.equal(f.service.inbox("admin").unread,1);
 assert.equal(f.service.snapshot().pending,1);await f.service.processDue();
 assert.equal(f.service.snapshot().sent,1);assert.equal(f.calls.length,1);
 const id=f.service.inbox("admin").items[0].id;assert.equal(f.service.markRead(id,"admin"),true);assert.equal(f.service.inbox("admin").unread,0);
 await f.service.save({notificationsEnabled:false});f.service.enqueue([{type:"opened",incident:{label:"RAM",severity:"critical"}}]);assert.equal(f.service.snapshot().pending,0);f.service.stop();
});
test("webhook rejects unsafe protocol, local networks and private IPs",()=>{
 for(const host of ["127.0.0.1","10.0.0.4","169.254.169.254","192.168.1.3","172.16.0.4","::1","::ffff:127.0.0.1"])assert.equal(blocked(host),true,host);
 for(const url of ["http://example.com","https://localhost/path","https://foo.internal/path","https://example.com:8443/a","https://user:pass@example.com/a"])assert.throws(()=>urlCheck(url));
 assert.equal(urlCheck("https://example.com/path").hostname,"example.com");
});

test("Baileys pairing is independent of notification activation",async()=>{let paired=0;const service=createService({filename:":memory:",repository:{load:async()=>({monitorEnabled:false,details:null})},baileys:{connect:async()=>{paired++;return {status:"qr_ready"};}}});assert.equal(service.settings().baileys.enabled,false);assert.equal((await service.connect()).status,"qr_ready");assert.equal(paired,1);assert.equal(service.snapshot().enabled,false);await assert.rejects(service.testChannel("baileys"),/Canal desativado/);});
