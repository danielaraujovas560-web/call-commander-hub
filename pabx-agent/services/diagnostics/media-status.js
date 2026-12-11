const {amiAction,onAmiEvent,nextActionId}=require("../../ami");
const {parseStatus,derive}=require("./media-metrics");
let previous=new Map();
async function collectStatus(){
 const id=nextActionId();
 try {
 const rows=await new Promise((resolve,reject)=>{
  const rows=[];let done=false;
  const finish=err=>{if(done)return;done=true;clearTimeout(timer);unsubscribe();err?reject(err):resolve(rows);};
  const unsubscribe=onAmiEvent(raw=>{
   const e=Object.fromEntries(Object.entries(raw||{}).map(([k,v])=>[k.toLowerCase(),v]));
   if(e.actionid!==id)return;
   if(e.event==="StatusComplete")return finish();
   if(e.event==="Status"&&String(e.channel).startsWith("PJSIP/")){
    if(rows.length>=5000)return finish(new Error("Status limit"));
    rows.push(parseStatus(e));
   }
  });
  const timer=setTimeout(()=>finish(new Error("Status timeout")),5000);
  amiAction({action:"Status",actionid:id,variables:"CHANNEL(audionativeformat),CHANNEL(rtcp,all,audio),CHANNEL(rtp,hold,audio),CHANNEL(rtp,direct,audio)"},4500).then(r=>{if(String(r.response).toLowerCase()!=="success")finish(new Error("Status rejected"));}).catch(finish);
 });
 const now=Date.now(),next=new Map(),result=[];
 for(const row of rows){const metrics=derive(row,previous.get(row.id),now);next.set(row.id,{...row,at:now,stalls:metrics.stalls});result.push({id:row.id,channel:row.channel,linkedid:row.linkedid,metrics});}
 previous=next;return result;
 }catch{previous.clear();return null;}
}
module.exports={collectStatus};
