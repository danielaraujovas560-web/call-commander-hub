const keys = ["Threads_connected","Threads_running","Max_used_connections","Questions","Slow_queries","Aborted_connects","Uptime"];
function numeric(v) { if(v==null || String(v).trim()==="")return null; const n=Number(v); return Number.isFinite(n)&&n>=0?n:null; }
function parseStatus(rows) { const m=new Map(rows.map(r=>[String(r.Variable_name).toLowerCase(),numeric(r.Value)])); return Object.fromEntries(keys.map(k=>[k,m.get(k.toLowerCase())??null])); }
function rate(a,b) { return a&&b&&a.Questions!=null&&b.Questions!=null&&a.Uptime!=null&&b.Uptime!=null&&b.Uptime>=a.Uptime&&b.Questions>=a.Questions&&b.at>a.at?(b.Questions-a.Questions)*1000/(b.at-a.at):null; }
function parseOdbc(output) {
 const s=Array.isArray(output)?output.join("\n"):typeof output==="string"?output:"";
 if(!/ODBC DSN Settings/i.test(s))return null;
 const rows=[];let row=null;
 for(const line of s.split("\n")){
  const name=line.match(/^\s*Name:\s*(\S+)\s*$/i);
  if(name){row={name:name[1],dsn:null,active:null,limit:null,connected:null};rows.push(row);continue;}
  if(!row)continue;
  const dsn=line.match(/^\s*DSN:\s*(\S+)\s*$/i);if(dsn)row.dsn=dsn[1];
  const conn=line.match(/^\s*Number of active connections:\s*(\d+)\s*\(out of\s*(\d+)\)/i);if(conn){row.active=+conn[1];row.limit=+conn[2];}
  const state=line.match(/^\s*Connected:\s*(yes|no)\s*$/i);if(state)row.connected=state[1].toLowerCase()==="yes";
 }
 return rows.slice(0,100);
}
function createCollector(pool,amiCommand){
 let cached=null,pending=null,last=null,size=null,sizeAt=0;const history=[];
 const query=async sql=>{const [rows]=await pool.query({sql,timeout:2500});return rows;};
 async function collect(){
  const at=Date.now();
  const [status,limit,odbc]=await Promise.all([
   query("SHOW GLOBAL STATUS WHERE Variable_name IN ("+keys.map(k=>"'"+k+"'").join(",")+")").then(parseStatus).catch(()=>null),
   query("SHOW GLOBAL VARIABLES LIKE 'max_connections'").then(r=>numeric(r[0]?.Value)).catch(()=>null),
   amiCommand("odbc show",3000).then(r=>parseOdbc(r.output??r.Output)).catch(()=>null)
  ]);
  if(!sizeAt||at-sizeAt>=300000){sizeAt=at;size=await query("SELECT SUM(DATA_LENGTH + INDEX_LENGTH) AS bytes FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()").then(r=>numeric(r[0]?.bytes)).catch(()=>null);}
  const sample=status?{...status,at}:null,qps=rate(last,sample);last=sample;
  history.push({at,qps,connected:status?.Threads_connected??null,running:status?.Threads_running??null});
  while(history.length>30||history[0].at<at-900000)history.shift();
  return {sampledAt:at,status,limit,qps,sizeBytes:size,sizeSampledAt:sizeAt,odbc,history:history.slice()};
 }
 return async function snapshot(){
  if(cached&&Date.now()-cached.sampledAt<30000)return cached;
  if(!pending)pending=collect().then(v=>(cached=v)).finally(()=>{pending=null;});
  let timer;try{return await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),6500);})]);}finally{clearTimeout(timer);}
 };
}
module.exports={createCollector,parseStatus,parseOdbc,rate,numeric};
