const finite=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
const percent=(used,total)=>finite(used)&&finite(total)&&total>0?100*used/total:null;
function observations(s){
 const out=[],at=Date.parse(s.sampledAt);
 const add=(key,label,value,w,c,time=at)=>out.push({key,label,value:finite(value)?value:null,warning:w,critical:c,at:time});
 const status=(key,label,v)=>add(key,label,v==="online"?0:v==="unavailable"?1:null,1,1);
 const sys=s.system||{},infra=s.infrastructure,db=s.databaseDetails;
 add("cpu","CPU (%)",sys.cpuPercent,80,95);
 add("ram","RAM (%)",finite(infra?.memory?.available)?percent(sys.memoryTotalBytes-infra.memory.available,sys.memoryTotalBytes):null,80,95);
 add("disk","Disco (%)",sys.disk?percent(sys.disk.totalBytes-sys.disk.availableBytes,sys.disk.totalBytes):null,80,95);
 add("db.connections","MariaDB conexões (%)",percent(db?.status?.Threads_connected,db?.limit),75,90,db?.sampledAt);
 status("db.status","MariaDB: acesso indisponível",s.database?.status);
 status("ami.status","AMI: acesso indisponível",s.asterisk?.status);
 status("ari.status","ARI: acesso indisponível",s.ari?.status);
 add("ami.latency","Latência AMI (ms)",s.amiLatencyMs,100,300);
 add("ari.latency","Latência ARI (ms)",s.ari?.latencyMs,100,300);
 for(const p of infra?.processes||[])add("fd:"+p.service,"Descritores "+p.service+" (%)",percent(p.fds,p.fdLimit),75,90,infra.sampledAt);
 const tasks=infra?.taskprocessors;
 if(tasks)for(const t of tasks.rows)add("task:"+t.name,"Fila "+t.name+" (%)",percent(t.queued,t.high),75,100,tasks.sampledAt);
 if(s.trunks?.status==="online")for(const t of s.trunks.rows){
 const last=t.monitor?.history?.at(-1);if(!last)continue;
 add("trunk:"+t.endpoint,"Latência "+t.endpoint+" (ms)",last.latencyMs,150,300,last.at);
 add("trunk.down:"+t.endpoint,"Tronco "+t.endpoint+" indisponível",last.state==="down"?1:last.state==="up"?0:null,1,1,last.at);
 }
 // Aggregate RTP observations to avoid unbounded per-call incident cardinality.
 for(const [key,label,field,w,c] of [["rtp.loss","Perda RTP máxima (%)","lossPercent",3,5],["rtp.jitter","Jitter RTP máximo (ms)","jitterMs",30,50]]){
 const values=(s.media?.sessions||[]).map(r=>r[field]).filter(finite);
 add(key,label,values.length?Math.max(...values):null,w,c);
 }
 return out;
}
function createEngine({confirm=3,maxKeys=10000,maxHistory=200,maxGap=120000}={}){
 const states=new Map(),history=[];let sequence=0,lastAt=null;
 function ingest(rows,now=Date.now()){
 const seen=new Set();
 for(const r of rows){
 if(!Number.isFinite(r.at)||seen.has(r.key))continue;seen.add(r.key);
 let st=states.get(r.key);
 if(!st){if(states.size>=maxKeys)continue;st={at:-Infinity,count:0,level:null,incident:null};states.set(r.key,st);}
 if(r.at<=st.at)continue;
 if(r.at-st.at>maxGap){st.count=0;st.level=null;}
 st.at=r.at;
 if(!finite(r.value)){st.count=0;st.level=null;continue;}
 const level=r.value>=r.critical?"critical":r.value>=r.warning?"warning":"normal";
 if(st.level===level)st.count++;else{st.level=level;st.count=1;st.since=r.at;}
 if(st.incident){st.incident.lastSeenAt=r.at;st.incident.value=r.value;st.incident.peak=Math.max(st.incident.peak,r.value);}
 if(st.count<confirm)continue;
 if(level==="normal"){if(st.incident){history.unshift({...st.incident,resolvedAt:r.at,durationMs:r.at-st.incident.startedAt});history.length=Math.min(history.length,maxHistory);st.incident=null;}}
 else if(!st.incident)st.incident={id:++sequence,key:r.key,label:r.label,severity:level,startedAt:st.since,confirmedAt:r.at,lastSeenAt:r.at,value:r.value,peak:r.value,threshold:level==="critical"?r.critical:r.warning};
 else{st.incident.severity=level;st.incident.threshold=level==="critical"?r.critical:r.warning;}
 }
 for(const [key,st] of states)if(!seen.has(key)){st.count=0;st.level=null;if(!st.incident&&now-st.at>maxGap)states.delete(key);}
 lastAt=now;
 }
 function snapshot(){const active=[...states.values()].map(s=>s.incident).filter(Boolean).map(i=>({...i}));return {sampledAt:lastAt,active:active.slice(0,200),activeCount:active.length,history:history.map(i=>({...i}))};}
 return {ingest,snapshot};
}
function createMonitor(collect,{interval=30000,engine=createEngine()}={}){
 let timer=null,running=false,enabled=false,lastErrorAt=null;
 async function tick(){if(running||!enabled)return;running=true;try{engine.ingest(observations(await collect()));lastErrorAt=null;}catch{lastErrorAt=Date.now();}finally{running=false;if(enabled){timer=setTimeout(tick,interval);timer.unref?.();}}}
 return {start(){if(enabled)return;enabled=true;timer=setTimeout(tick,interval);timer.unref?.();},stop(){enabled=false;clearTimeout(timer);},snapshot(){return {enabled,lastErrorAt,...engine.snapshot()};}};
}
module.exports={observations,createEngine,createMonitor};
