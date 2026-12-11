const https=require("node:https"),dns=require("node:dns").promises,net=require("node:net");
function blocked(address){
 const ip=net.isIP(address);if(!ip)return true;
 if(ip===4){const a=address.split(".").map(Number);return a[0]===0||a[0]===10||a[0]===127||a[0]>=224||a[0]===169&&a[1]===254||a[0]===172&&a[1]>=16&&a[1]<=31||a[0]===192&&a[1]===168||a[0]===100&&a[1]>=64&&a[1]<=127||a[0]===192&&a[1]===0||a[0]===198&&[18,19].includes(a[1]);}
 const low=address.toLowerCase();if(low==="::1"||low==="::"||low.startsWith("fe80:")||low.startsWith("fc")||low.startsWith("fd")||low.startsWith("ff"))return true;
 if(low.startsWith("::ffff:")){const v=low.slice(7);if(net.isIP(v)===4)return blocked(v);const parts=v.split(":");if(parts.length===2){const n=parts.map(x=>parseInt(x,16));return blocked([n[0]>>8,n[0]&255,n[1]>>8,n[1]&255].join("."));}}
 return false;
}
function urlCheck(raw){const u=new URL(raw);if(u.protocol!=="https:"||u.port&&u.port!=="443"||u.username||u.password||u.hash||u.hostname.length>253||u.href.length>2048||net.isIP(u.hostname))throw Error("URL HTTPS pública obrigatória");if(["localhost","localhost.localdomain"].includes(u.hostname)||u.hostname.endsWith(".local")||u.hostname.endsWith(".internal"))throw Error("Destino local não permitido");return u;}
async function safePost(url,body,headers={},method="POST",{resolve=dns.lookup}={}){
 const u=urlCheck(url);const addresses=await resolve(u.hostname,{all:true,verbatim:true});if(!addresses.length||addresses.some(a=>blocked(a.address)))throw Error("Destino de rede não permitido");const pinned=addresses[0];
 if(!["POST","PUT"].includes(method))throw Error("Método não autorizado");
 const payload=JSON.stringify(body);if(payload.length>16384)throw Error("Payload muito grande");
 const safeHeaders={"Content-Type":"application/json","Content-Length":Buffer.byteLength(payload)};
 for(const [k,v] of Object.entries(headers)){if(!/^[A-Za-z0-9-]{1,50}$/.test(k)||["host","connection","content-length","transfer-encoding","content-type","proxy-authorization","cookie"].includes(k.toLowerCase())||typeof v!=="string"||v.length>1024||/[\r\n]/.test(v))throw Error("Header inválido");safeHeaders[k]=v;}
 return new Promise((resolvePromise,reject)=>{
 const req=https.request(u,{method,headers:safeHeaders,timeout:5000,lookup:(_host,_opts,callback)=>callback(null,pinned.address,pinned.family)},res=>{res.resume();res.on("end",()=>{if(res.statusCode>=200&&res.statusCode<300)resolvePromise();else reject(Error("HTTP "+res.statusCode));});});
 req.on("timeout",()=>req.destroy(Error("timeout")));req.on("error",reject);req.end(payload);
 });
}
module.exports={safePost,urlCheck,blocked};
