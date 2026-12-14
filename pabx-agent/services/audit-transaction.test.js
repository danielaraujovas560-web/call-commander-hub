const test=require("node:test"),assert=require("node:assert/strict");
const {prepareMutation,commitMutation}=require("./audit-transaction");
test("mutation audit precedes commit and does not duplicate finish event",async()=>{
 const calls=[],conn={query:async(q,args)=>{calls.push("read");return [[{endpoint_id:"12000",nome:calls.length===1?"Antes":"Depois"}]];},commit:async()=>calls.push("commit")};
 const req={authType:"user",userId:"u-1",role:"admin",tenantId:7},res={locals:{}};
 const m=await prepareMutation(conn,req,"extensions.update","12000");
 const audit={recordInTransaction:async(c,e)=>{assert.equal(c,conn);assert.equal(e.changes.mode,"transactional");assert.equal(e.changes.fields.find(f=>f.key==="nome").state,"changed");calls.push("audit");},committed:()=>calls.push("count")};
 await commitMutation(conn,req,res,m,{audit});
 assert.deepEqual(calls,["read","read","audit","commit","count"]);assert.equal(res.locals.adminAudit.auditCommitted,true);
});
test("unknown resource and audit failure cannot commit",async()=>{
 const req={authType:"user",userId:"u-1",tenantId:7},res={locals:{}};
 await assert.rejects(prepareMutation({query:async()=>[[]]},req,"extensions.delete","12000"),e=>e.status===404);
 let committed=false;const conn={query:async()=>[[{nome:"A"}]],commit:async()=>{committed=true;}};
 const m=await prepareMutation(conn,req,"extensions.update","12000");
 await assert.rejects(commitMutation(conn,req,res,m,{audit:{recordInTransaction:async()=>{throw Error("DB audit down");}}}),/DB audit down/);assert.equal(committed,false);
});
