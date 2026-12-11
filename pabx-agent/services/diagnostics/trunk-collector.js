const pool=require("../../config/db");
const {contacts}=require("./ami-collector");
// Static contacts may have an empty or non-matching Endpoint field.
function matchesContact(endpoint, contact) {
  const name = String(endpoint).trim();
  if (!name) return false;
  if (String(contact.endpoint || "").trim() === name) return true;
  const object = String(contact.object || "").trim();
  // Asterisk contact object IDs use AOR@@hash; CLI uses AOR/URI.
  const aor = object.split(/@@|\/|;/, 1)[0];
  return aor === name + "-aor" || aor === name;
}
let pending=null;
function trunks(){
  if(!pending) pending=Promise.all([pool.query({sql:"SELECT DISTINCT tronco_pjsip FROM troncos WHERE tronco_pjsip IS NOT NULL",timeout:3000}),contacts()]).then(([[rows],all])=>({status:"online",rows:rows.map(r=>{
    const endpoint=String(r.tronco_pjsip);
    const matches=all.filter(c=>matchesContact(endpoint,c));
    return {endpoint,contacts:matches.map(({status,latencyMs})=>({status,latencyMs}))};
  })})).catch(()=>({status:"unavailable",rows:[]})).finally(()=>{pending=null;});
  let timer;
  return Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve({status:"unavailable",rows:[]}),4500);})]).finally(()=>clearTimeout(timer));
}
module.exports={trunks};
