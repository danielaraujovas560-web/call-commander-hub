const pool=require("../../config/db");
const {contacts}=require("./ami-collector");
let pending=null;
function trunks(){
  if(!pending) pending=Promise.all([pool.query({sql:"SELECT DISTINCT tronco_pjsip FROM troncos WHERE tronco_pjsip IS NOT NULL",timeout:3000}),contacts()]).then(([[rows],all])=>({status:"online",rows:rows.map(r=>{
    const endpoint=String(r.tronco_pjsip);
    const matches=all.filter(c=>c.endpoint===endpoint || (!c.endpoint && (c.object.startsWith(endpoint+"-aor/")||c.object.startsWith(endpoint+"-aor;"))));
    return {endpoint,contacts:matches.map(({status,latencyMs})=>({status,latencyMs}))};
  })})).catch(()=>({status:"unavailable",rows:[]})).finally(()=>{pending=null;});
  let timer;
  return Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve({status:"unavailable",rows:[]}),4500);})]).finally(()=>clearTimeout(timer));
}
module.exports={trunks};
