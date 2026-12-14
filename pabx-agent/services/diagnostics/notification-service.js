const path=require("node:path"),{randomUUID}=require("node:crypto");
const {DatabaseSync}=require("node:sqlite"),fs=require("node:fs");
const {defaultPath}=require("./alert-store"),{safePost,urlCheck}=require("./notification-http"),{createNotificationBaileys}=require("./notification-baileys");
const {createRepository}=require("./notification-settings-db");
const defaults=()=>({monitorEnabled:process.env.DIAGNOSTICS_ALERTS==="true"||(process.env.DIAGNOSTICS_ALERTS!=="false"&&process.env.DIAGNOSTICS_SIMULATION==="true"),notificationsEnabled:false,minSeverity:"warning",events:{opened:true,severity:true,resolved:true},webhook:{enabled:false,url:"",method:"POST",headers:{},template:""},telegram:{enabled:false,token:"",chats:""},baileys:{enabled:false,phones:""}});
const split=(s)=>String(s||"").split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean).slice(0,10);
const safeConfig=c=>({...c,webhook:{...c.webhook,headers:{},headersConfigured:Object.keys(c.webhook.headers).length>0},telegram:{...c.telegram,token:"",tokenConfigured:!!c.telegram.token}});
function validate(prev,input){
 if(!input||typeof input!=="object"||Array.isArray(input))throw Error("Configuração inválida");
 const bool=(v,k)=>{if(typeof v!=="boolean")throw Error(k+" inválido");return v;};
 const str=(v,k,max=1024)=>{if(typeof v!=="string"||v.length>max)throw Error(k+" inválido");return v.trim();};
 const c=structuredClone(prev);
 for(const key of Object.keys(input))if(!["monitorEnabled","notificationsEnabled","minSeverity","events","webhook","telegram","baileys"].includes(key))throw Error("Campo não permitido");
 if(input.monitorEnabled!==undefined)c.monitorEnabled=bool(input.monitorEnabled,"monitorEnabled");
 if(input.notificationsEnabled!==undefined)c.notificationsEnabled=bool(input.notificationsEnabled,"notificationsEnabled");
 if(input.minSeverity!==undefined){if(!["warning","critical"].includes(input.minSeverity))throw Error("Gravidade inválida");c.minSeverity=input.minSeverity;}
 if(input.events!==undefined){for(const [k,v] of Object.entries(input.events)){if(!["opened","severity","resolved"].includes(k))throw Error("Evento inválido");c.events[k]=bool(v,k);}}
 for(const k of ["webhook","telegram","baileys"]){if(input[k]!==undefined){if(!input[k]||typeof input[k]!=="object")throw Error("Canal inválido");for(const [field,value] of Object.entries(input[k])){
 if(field==="enabled")c[k].enabled=bool(value,k);
 else if(k==="webhook"&&field==="url"){const v=str(value,field,2048);if(v)urlCheck(v);c.webhook.url=v;}
 else if(k==="webhook"&&field==="method"){if(!["POST","PUT"].includes(value))throw Error("Método inválido");c.webhook.method=value;}
 else if(k==="webhook"&&field==="headers"){if(value===null)c.webhook.headers={};else{if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length>8)throw Error("Headers inválidos");for(const [h,v] of Object.entries(value))if(!/^[a-zA-Z0-9-]{1,50}$/.test(h)||/^(host|cookie|content-length|transfer-encoding|connection|content-type)$/i.test(h)||typeof v!=="string"||v.length>1024||/[\r\n]/.test(v))throw Error("Header inválido");c.webhook.headers=value;}}
 else if(k==="webhook"&&field==="template")c.webhook.template=str(value,field,4000);
 else if(k==="telegram"&&field==="token"){const v=str(value,field,200);if(v&&!/^\d+:[a-zA-Z0-9_-]+$/.test(v))throw Error("Token inválido");if(v)c.telegram.token=v;}
 else if(k==="telegram"&&field==="clearToken"&&value===true)c.telegram.token="";
 else if(k==="telegram"&&field==="chats"){const v=str(value,field,1000);if(split(v).some(x=>!/^-?\d+$/.test(x)))throw Error("Chat ID inválido");c.telegram.chats=v;}
 else if(k==="baileys"&&field==="phones"){const v=str(value,field,1000);if(split(v).some(x=>!/^\+?\d{10,15}$/.test(x.replace(/[\s()-]/g,""))))throw Error("Telefone inválido");c.baileys.phones=v;}
 else throw Error("Campo do canal não permitido");
 }}}
 return c;
}
function render(event,template){
 const i=event.incident||{},vars={hostname:require("node:os").hostname(),event:event.type,severity:i.severity||"",incident:i.label||"",value:i.value??"",threshold:i.threshold??"",peak:i.peak??"",duration:i.durationMs??"",timestamp:new Date(event.at).toISOString(),message:i.label||""};
 const msg=template||"PABX: {{event}} • {{incident}} • {{severity}}";
 return msg.replace(/{{\s*(\w+)\s*}}/g,(_,key)=>String(Object.hasOwn(vars,key)?vars[key]:"")).slice(0,4000);
}
function createService({filename=path.join(path.dirname(defaultPath()),"notifications.sqlite"),sender=null,baileys=null,clock=Date.now,repository=createRepository(require("../../config/db")),onMonitorChange=()=>{}}={}){
 let db=null,config=defaults(),worker=null,settingsWorker=null,busy=false;const dirname=path.dirname(filename);
 function init(){if(db)return; if(filename!==":memory:")fs.mkdirSync(dirname,{recursive:true,mode:0o700});db=new DatabaseSync(filename);db.exec("PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY,created INTEGER NOT NULL,event TEXT NOT NULL); CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY,event_id TEXT NOT NULL,channel TEXT NOT NULL,destination TEXT NOT NULL,state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL,last_error TEXT); CREATE TABLE IF NOT EXISTS event_reads (event_id TEXT NOT NULL,user_id TEXT NOT NULL,PRIMARY KEY(event_id,user_id)); CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries(state,next_at);");if(!baileys)baileys=createNotificationBaileys({root:dirname});}
 function settings(){init();return safeConfig(structuredClone(config));}
 function fromStored(loaded) {
   const next = defaults();
   if (loaded.details) {
     for (const key of ["notificationsEnabled","minSeverity","events","webhook","telegram","baileys"]) {
       if (loaded.details[key] !== undefined) next[key] = loaded.details[key];
     }
   }
   if (loaded.monitorEnabled !== null) next.monitorEnabled = loaded.monitorEnabled;
   return next;
 }
 async function refresh() {
   init();
   const next = fromStored(await repository.load());
   const changed = config.monitorEnabled !== next.monitorEnabled;
   config = next;
   if (changed) onMonitorChange(config.monitorEnabled);
   return settings();
 }
 async function save(input, transaction) {
   init();
   let next;
   if (transaction) {
     next = await repository.save(null, {
       merge(previous) {
         try { return validate(fromStored(previous), input); }
         catch (error) { throw Object.assign(Error("Configuração inválida."), {status:400}); }
       },
       async stage(conn, previous, saved) {
         const changes = require("../audit-snapshots").notificationDiff(fromStored(previous), saved);
         if (!changes) throw Error("Projeção indisponível");
         await transaction.stage(conn, changes);
       },
     });
     transaction.committed();
   } else {
     next = validate(config, input);
     await repository.save(next);
   }
   const changed = config.monitorEnabled !== next.monitorEnabled;
   config = next;
   if (!next.notificationsEnabled) db.prepare("UPDATE deliveries SET state='cancelled' WHERE state='pending'").run();
   if (changed) onMonitorChange(next.monitorEnabled);
   return settings();
 }
 function baileyState(){init();return baileys.state();}
 async function connect(){init();return baileys.connect();}
 async function disconnect(){init();return baileys.disconnect();}
 function enqueue(events){init();const insert=db.prepare("INSERT INTO events(id,created,event) VALUES(?,?,?)");const delivery=db.prepare("INSERT INTO deliveries(id,event_id,channel,destination,state,next_at) VALUES(?,?,?,?,?,?)");
 db.exec("BEGIN");try{for(const e of events){const event={...e,eventId:randomUUID(),at:clock()};insert.run(event.eventId,event.at,JSON.stringify(event));if(config.notificationsEnabled&&config.events[e.type]&&(config.minSeverity==="warning"||e.incident.severity==="critical")){for(const channel of ["webhook","telegram","baileys"]){const c=config[channel];if(!c.enabled)continue;const destinations=channel==="webhook"?(c.url?[c.url]:[]):channel==="telegram"?(c.token?split(c.chats):[]):split(c.phones);for(const dest of destinations)delivery.run(randomUUID(),event.eventId,channel,dest,"pending",event.at);}}}
 const expired=db.prepare("SELECT id FROM events WHERE id NOT IN (SELECT event_id FROM deliveries WHERE state='pending') ORDER BY created DESC LIMIT -1 OFFSET 500").all();
 for(const row of expired){db.prepare("DELETE FROM event_reads WHERE event_id=?").run(row.id);db.prepare("DELETE FROM deliveries WHERE event_id=?").run(row.id);db.prepare("DELETE FROM events WHERE id=?").run(row.id);}
 db.prepare("DELETE FROM deliveries WHERE state IN ('sent','failed','cancelled') AND next_at<?").run(clock()-30*86400000);
 db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;} }
 function inbox(user){init();const rows=db.prepare("SELECT e.id,e.created,e.event,(r.event_id IS NOT NULL) AS read FROM events e LEFT JOIN event_reads r ON r.event_id=e.id AND r.user_id=? ORDER BY e.created DESC LIMIT 50").all(String(user));return {items:rows.map(r=>({id:r.id,createdAt:r.created,read:!!r.read,...JSON.parse(r.event)})),unread:db.prepare("SELECT count(*) AS n FROM events e LEFT JOIN event_reads r ON r.event_id=e.id AND r.user_id=? WHERE r.event_id IS NULL").get(String(user)).n};}
 function markRead(id,user){init();if(!db.prepare("SELECT id FROM events WHERE id=?").get(id))return false;db.prepare("INSERT OR IGNORE INTO event_reads(event_id,user_id) VALUES(?,?)").run(id,String(user));return true;}
 function history(){init();return db.prepare("SELECT channel,state,attempts,next_at,last_error FROM deliveries ORDER BY next_at DESC LIMIT 50").all().map(r=>({...r,last_error:r.last_error||null}));}
 async function send(channel,destination,event){const msg=render(event,channel==="webhook"?config.webhook.template:"");if(sender)return sender(channel,destination,event,msg);
 if(channel==="webhook"){let payload={event:event.type,incident:event.incident,message:msg,id:event.eventId};if(config.webhook.template){try{payload=JSON.parse(msg);}catch{payload={message:msg,event:event.type,incident:event.incident};}}return safePost(destination,payload,config.webhook.headers,config.webhook.method);}
 if(channel==="telegram")return safePost("https://api.telegram.org/bot"+config.telegram.token+"/sendMessage",{chat_id:destination,text:msg});
 if(channel==="baileys")return baileys.send(destination,msg);
 throw Error("Canal inválido");}
 async function processDue(){init();if(busy||!config.notificationsEnabled)return;busy=true;try{const due=db.prepare("SELECT d.id,d.event_id,d.channel,d.destination,d.attempts,e.event FROM deliveries d JOIN events e ON e.id=d.event_id WHERE d.state='pending' AND d.next_at<=? ORDER BY d.next_at LIMIT 10").all(clock());for(const row of due){if(!config[row.channel]?.enabled)continue;try{await send(row.channel,row.destination,JSON.parse(row.event));db.prepare("UPDATE deliveries SET state='sent',attempts=attempts+1,last_error=NULL,next_at=? WHERE id=?").run(clock(),row.id);}catch(e){const attempt=row.attempts+1;db.prepare("UPDATE deliveries SET state=?,attempts=?,next_at=?,last_error=? WHERE id=?").run(attempt>=5?"failed":"pending",attempt,clock()+Math.min(900000,30000*2**(attempt-1)),String(e.message||"falha").slice(0,120),row.id);}}}finally{busy=false;}}
 async function testChannel(channel){init();if(!["webhook","telegram","baileys"].includes(channel)||!config[channel].enabled)throw Error("Canal desativado");const event={type:"opened",eventId:randomUUID(),at:clock(),incident:{label:"TESTE MANUAL - Diagnóstico PABX",severity:"warning",value:0,threshold:0,peak:0}};const destinations=channel==="webhook"?[config.webhook.url]:channel==="telegram"?split(config.telegram.chats):split(config.baileys.phones);if(!destinations.length||destinations.length>10)throw Error("Destinatários não configurados");for(const d of destinations)await send(channel,d,event);return {ok:true,count:destinations.length};}
 async function start(){init();if(worker)return;try{await refresh();}catch{config=defaults();}onMonitorChange(config.monitorEnabled);worker=setInterval(()=>{void processDue().catch(()=>{});},5000);worker.unref?.();settingsWorker=setInterval(()=>{void refresh().catch(()=>{});},30000);settingsWorker.unref?.();if(config.baileys.enabled)void baileys.connect().catch(()=>{});}
 function stop(){clearInterval(worker);clearInterval(settingsWorker);worker=null;settingsWorker=null;}
 function snapshot(){init();return {enabled:config.notificationsEnabled,channels:["webhook","telegram","baileys"].filter(k=>config[k].enabled),pending:db.prepare("SELECT count(*) AS n FROM deliveries WHERE state='pending'").get().n,sent:db.prepare("SELECT count(*) AS n FROM deliveries WHERE state='sent'").get().n,failed:db.prepare("SELECT count(*) AS n FROM deliveries WHERE state='failed'").get().n,dropped:0};}
 return {init,settings,refresh,save,enqueue,inbox,markRead,history,testChannel,processDue,start,stop,snapshot,baileyState,connect,disconnect};
}
module.exports={createService,validate,render};
