const {randomUUID}=require("node:crypto");
const {cleanFieldChanges}=require("./audit-snapshots");
const actions=new Set(["auth.login","users.create","users.update","users.delete","users.role","tenants.link","tenants.unlink","clients.create","clients.update","clients.limits","clients.delete","config.update","firewall.create","firewall.delete","diagnostics.ack","notifications.configure","notifications.test","notifications.connect","notifications.disconnect"]);
for(const action of require("./tenant-audit-rules").actions)actions.add(action);
for(const action of ["auth.logout","softphone.login","softphone.refresh","softphone.logout","tenants.upsert","notifications.read","diagnostics.simulation","recordings.access","cdr.ai_access","siptrace.access","conferences.mute"])actions.add(action);
const short=(value,max=128)=>typeof value==="string"?value.slice(0,max):null;
const identifier=value=>typeof value==="string"&&/^[a-zA-Z0-9_.:+-]{1,128}$/.test(value)?value:null;
const safeConfigKeys=new Set(["modulos.ia","modulos.pesquisa_satisfacao","modulos.cdr_csv","firewall.auto_block","firewall.max_auth_failures"]);
function safeConfigValue(v){return typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v)||typeof v==="string"&&/^(true|false|\d{1,12})$/.test(v)?v:null;}
function cleanChanges(changes){
 if(!changes)return null;
 if(changes.fields)return cleanFieldChanges(changes);
 if(safeConfigKeys.has(changes.key))return {key:changes.key,before:safeConfigValue(changes.before),after:safeConfigValue(changes.after)};
 if(changes.key==="ativo"){const flag=v=>v===true||v===1||v==="1"?true:v===false||v===0||v==="0"?false:null;return {key:"ativo",before:flag(changes.before),after:flag(changes.after)};}
 return null;
}
function parseChanges(raw){try{return raw?cleanChanges(JSON.parse(raw)):null;}catch{return null;}}
function normalize(e){
 if(!actions.has(e.action))throw Error("Ação de auditoria inválida");
 if(!Number.isInteger(e.status)||e.status<100||e.status>599)throw Error("Status inválido");
 return {id:randomUUID(),actorId:identifier(e.actorId),actorRole:["admin","cliente"].includes(e.actorRole)?e.actorRole:null,action:e.action,resourceId:identifier(e.resourceId),tenantId:Number.isSafeInteger(e.tenantId)&&e.tenantId>0?e.tenantId:null,status:e.status,changes:cleanChanges(e.changes)};
}
function createAudit({pool,dev=process.env.DIAGNOSTICS_SIMULATION==="true",maxPending=100}){
 const table=dev?"audit_admin_events_dev":"audit_admin_events";
 let ready=false,initPromise=null,pending=0,written=0,failed=0,dropped=0;
 async function init(){
  if(ready)return;
  if(!initPromise)initPromise=pool.query("CREATE TABLE IF NOT EXISTS "+table+" (id CHAR(36) NOT NULL PRIMARY KEY,created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),actor_id VARCHAR(128) NULL,actor_role VARCHAR(16) NULL,action VARCHAR(64) NOT NULL,resource_id VARCHAR(128) NULL,tenant_id BIGINT UNSIGNED NULL,http_status SMALLINT UNSIGNED NOT NULL,changes_json LONGTEXT NULL,INDEX idx_time(created_at,id),INDEX idx_actor(actor_id,created_at),INDEX idx_action(action,created_at),INDEX idx_tenant(tenant_id,created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4").then(()=>{ready=true;}).finally(()=>{initPromise=null;});
  return initPromise;
 }
 async function record(event){
  if(pending>=maxPending){dropped++;return false;}
  pending++;
  try{const e=normalize(event);await init();await pool.query("INSERT INTO "+table+" (id,actor_id,actor_role,action,resource_id,tenant_id,http_status,changes_json) VALUES (?,?,?,?,?,?,?,?)",[e.id,e.actorId,e.actorRole,e.action,e.resourceId,e.tenantId,e.status,e.changes?JSON.stringify(e.changes):null]);written++;return true;}
  catch{failed++;return false;}finally{pending--;}
 }
 async function list(filters={}){
  await init();
  const limit=Math.min(100,Math.max(1,Number.isSafeInteger(Number(filters.limit))?Number(filters.limit):50)),page=Math.min(10000,Math.max(1,Number.isSafeInteger(Number(filters.page))?Number(filters.page):1));
  const clauses=[],args=[];
  if(filters.action){if(!actions.has(filters.action))throw Error("Ação inválida");clauses.push("action=?");args.push(filters.action);}
  if(filters.resource){const resource=identifier(filters.resource);if(!resource)throw Error("Recurso inválido");clauses.push("resource_id=?");args.push(resource);}
  if(filters.actor){const actor=identifier(filters.actor);if(!actor)throw Error("Usuário inválido");clauses.push("actor_id=?");args.push(actor);}
  if(filters.tenant){const id=Number(filters.tenant);if(!Number.isSafeInteger(id)||id<=0)throw Error("Tenant inválido");clauses.push("tenant_id=?");args.push(id);}
  if(filters.outcome){if(!["success","failure"].includes(filters.outcome))throw Error("Resultado inválido");clauses.push(filters.outcome==="success"?"http_status BETWEEN 200 AND 299":"http_status NOT BETWEEN 200 AND 299");}
  const days=filters.days==null?7:Number(filters.days);if(![1,7,30,90].includes(days))throw Error("Período inválido");clauses.push("created_at>=DATE_SUB(NOW(),INTERVAL ? DAY)");args.push(days);
  const where=" WHERE "+clauses.join(" AND ");
  const [[count]]=await pool.query("SELECT COUNT(*) AS total FROM "+table+where,args);
  const [rows]=await pool.query("SELECT a.*, (SELECT p.nome FROM profiles p WHERE p.id=a.actor_id LIMIT 1) AS actor_name FROM "+table+" a"+where+" ORDER BY a.created_at DESC,a.id DESC LIMIT ? OFFSET ?",[...args,limit,(page-1)*limit]);
  return {page,limit,total:Number(count.total),items:rows.map(({changes_json,...row})=>({...row,changes:parseChanges(changes_json)})),status:snapshot()};
 }
 function snapshot(){return {ready,pending,written,failed,dropped,environment:dev?"dev":"production"};}
 return {init,record,list,snapshot};
}
module.exports={createAudit,normalize,cleanChanges,actions};
