const test=require("node:test"),assert=require("node:assert/strict");
const {parseStatus,derive}=require("./media-metrics");
test("native status and interval metrics",()=>{
 const e={uniqueid:"1",channel:"PJSIP/a",channelstatedesc:"Up",variable:{"CHANNEL(audionativeformat)":"(alaw)","CHANNEL(rtcp,all,audio)":"ssrc=1;themssrc=2;rxcount=100;txcount=100;lp=0;rlp=0;rxjitter=0.002;txjitter=0.003;rtt=0.04","CHANNEL(rtp,hold,audio)":"0","CHANNEL(rtp,direct,audio)":"(null)"}};
 const p=parseStatus(e),r={...p,rx:200,tx:200,rlp:1};
 assert.equal(derive(p,null,0).lossPercent,null);
 const m=derive(r,{...p,at:0},15000);assert.equal(m.lossPercent,1);assert.equal(m.jitterMs,3);assert.equal(m.clockHz,8000);
 assert.equal(derive({...r,ssrc:"3"},{...p,at:0},15000).lossPercent,null);
});
