const test=require("node:test"),assert=require("node:assert/strict"),{EventEmitter}=require("node:events");
const {createDispatcher}=require("./ami-dispatcher");
const {createReadyHandler}=require("./ari-ready-handler");
test("concurrent AMI subscriptions share one physical listener and can all be removed",()=>{
 const emitter=new EventEmitter(),dispatcher=createDispatcher(emitter);let hits=0;
 const unsub=Array.from({length:100},()=>dispatcher.subscribe(()=>hits++));
 assert.equal(emitter.listenerCount("managerevent"),1);emitter.emit("managerevent",{});assert.equal(hits,100);
 unsub.forEach(fn=>fn());assert.equal(dispatcher.count(),0);emitter.emit("managerevent",{});assert.equal(hits,100);
});
test("AMI subscriber errors do not interrupt other subscribers",async()=>{
 const emitter=new EventEmitter(),errors=[],dispatcher=createDispatcher(emitter,e=>errors.push(e.message));let hits=0;
 dispatcher.subscribe(()=>{throw Error("sync");});dispatcher.subscribe(async()=>{throw Error("async");});dispatcher.subscribe(()=>hits++);
 emitter.emit("managerevent",{});await Promise.resolve();assert.equal(hits,1);assert.deepEqual(errors,["sync","async"]);
});
test("concurrent ARI callbacks initialize once and coalesce reconciliation",async()=>{
 let init=0,logs=0,reconcile=0,release;const gate=new Promise(r=>release=r),client={};
 const ready=createReadyHandler({initialize:async()=>{init++;await gate;},onInitialized:()=>logs++,reconcile:async()=>{reconcile++;}});
 const a=ready(client),b=ready(client);release();await Promise.all([a,b]);assert.equal(init,1);assert.equal(logs,1);
 await Promise.all([ready(client,{reconectado:true}),ready(client,{reconectado:true})]);assert.equal(reconcile,1);
 await ready({});assert.equal(init,2);
});
