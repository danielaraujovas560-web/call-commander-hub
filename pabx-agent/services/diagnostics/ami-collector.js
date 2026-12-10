const { amiAction, onAmiEvent, nextActionId } = require("../../ami");
const { performance } = require("node:perf_hooks");
const normalize = event => Object.fromEntries(Object.entries(event || {}).map(([k,v]) => [k.toLowerCase(),v]));
const numeric = v => v == null || String(v).trim() === "" || !Number.isFinite(Number(v)) || Number(v)<0 ? null : Number(v);
async function ping() {
  const start = performance.now();
  try {
    const r = normalize(await amiAction({action:"Ping"}, 3000));
    return String(r.response).toLowerCase() === "success" ? Math.round((performance.now()-start)*100)/100 : null;
  } catch { return null; }
}
function contacts() {
  return new Promise((resolve,reject) => {
    const id = nextActionId(), rows = [];
    let done = false;
    const finish = (err) => {
      if(done) return;
      done=true; clearTimeout(timer); unsubscribe();
      if(err) reject(err); else resolve(rows);
    };
    const unsubscribe = onAmiEvent(raw => {
      const e=normalize(raw);
      if(e.actionid!==id) return;
      if(e.event==="ContactList") {
        if(rows.length>=20000) return finish(new Error("Contact limit"));
        const us=numeric(e.roundtripusec);
        rows.push({endpoint:String(e.endpoint||""), object:String(e.objectname||""), status:String(e.status||"Unknown"), latencyMs:e.status==="Reachable" && us!==null ? us/1000:null});
      }
      if(e.event==="ContactListComplete") finish();
    });
    const timer=setTimeout(()=>finish(new Error("Contact timeout")),4000);
    amiAction({action:"PJSIPShowContacts",actionid:id},3500).then(r=>{
      if(String(normalize(r).response).toLowerCase()!=="success") finish(new Error("Contact action rejected"));
    }).catch(finish);
  });
}
module.exports={ping,contacts,normalize,numeric};
