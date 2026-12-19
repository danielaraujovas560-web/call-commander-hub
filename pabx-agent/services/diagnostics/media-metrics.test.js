const test = require("node:test"),
  assert = require("node:assert/strict");
const { parseStatus, derive } = require("./media-metrics");
test("native status and interval metrics", () => {
  const e = {
    uniqueid: "1",
    channel: "PJSIP/a",
    channelstatedesc: "Up",
    variable: {
      "CHANNEL(audionativeformat)": "(alaw)",
      "CHANNEL(rtcp,all,audio)":
        "ssrc=1;themssrc=2;rxcount=100;txcount=100;lp=0;rlp=0;rxjitter=0.002;txjitter=0.003;rtt=0.04",
      "CHANNEL(rtp,hold,audio)": "0",
      "CHANNEL(rtp,direct,audio)": "(null)",
    },
  };
  const p = parseStatus(e),
    r = { ...p, rx: 200, tx: 200, rlp: 1 };
  assert.equal(derive(p, null, 0).lossPercent, null);
  const m = derive(r, { ...p, at: 0 }, 15000);
  assert.equal(m.lossPercent, 1);
  assert.equal(m.jitterMs, 3);
  assert.equal(m.clockHz, 8000);
  assert.equal(derive({ ...r, ssrc: "3" }, { ...p, at: 0 }, 15000).lossPercent, null);
});

function collectorFixture(channels, passive, unavailableId) {
  const { readFileSync } = require("node:fs");
  const { compileFunction } = require("node:vm");
  const listeners = new Set(),
    requests = [];
  let sequence = 0;
  const emit = (event) => {
    for (const listener of listeners) listener(event);
  };
  const ami = {
    nextActionId: () => String(++sequence),
    onAmiEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async amiAction(request) {
      requests.push(request);
      const rows = request.channel
        ? channels.filter((row) => row.Channel === request.channel)
        : channels;
      if (request.channel && rows[0]?.Uniqueid === unavailableId) return { response: "Error" };
      for (const row of rows)
        emit({
          ...row,
          Event: "Status",
          ActionID: request.actionid,
          Variable: {
            "CHANNEL(audionativeformat)": "(alaw)",
            ...(request.channel
              ? {
                  "CHANNEL(rtp,hold,audio)": "0",
                  "CHANNEL(rtcp,all,audio)": "rxcount=10;txcount=25",
                }
              : {}),
          },
        });
      emit({ Event: "StatusComplete", ActionID: request.actionid });
      return { response: "Success" };
    },
  };
  const module = { exports: {} };
  compileFunction(readFileSync(require.resolve("./media-status"), "utf8"), ["module", "require"])(
    module,
    (id) =>
      id === "../../ami"
        ? ami
        : id === "./rtp-collector"
          ? { snapshot: () => passive }
          : require(id),
  );
  return { collect: module.exports.collectStatus, requests, listeners };
}

test("Status skips media reads for ringing channels without evidence of RTP", async () => {
  const channels = [
    { Uniqueid: "ring", Channel: "PJSIP/test-ring", ChannelStateDesc: "Ringing" },
    { Uniqueid: "early", Channel: "PJSIP/test-early", ChannelStateDesc: "Ringing" },
    { Uniqueid: "up", Channel: "PJSIP/test-up", ChannelStateDesc: "Up" },
  ];
  const { collect, requests, listeners } = collectorFixture(channels, [{ id: "early" }]);
  const rows = await collect();
  assert.deepEqual(
    rows.map((row) => row.id),
    ["ring", "early", "up"],
  );
  assert.equal(requests[0].variables, "CHANNEL(audionativeformat)");
  assert.deepEqual(
    requests.slice(1).map((request) => request.channel),
    ["PJSIP/test-early", "PJSIP/test-up"],
  );
  assert.equal(rows[0].metrics.rxPackets, null);
  assert.equal(rows[1].metrics.rxPackets, 10);
  assert.equal(rows[2].metrics.txPackets, 25);
  assert.equal(listeners.size, 0);
});

test("A disappearing channel keeps inventory and targeted media reads are capped", async () => {
  const channels = Array.from({ length: 32 }, (_, i) => ({
    Uniqueid: String(i),
    Channel: "PJSIP/test-" + i,
    ChannelStateDesc: "Up",
  }));
  const { collect, requests, listeners } = collectorFixture(channels, [], "0");
  const initial = await collect();
  assert.equal(requests.length, 25);
  assert.equal(initial.length, 32);
  assert.equal(initial[0].metrics.rxPackets, null);
  assert.equal(initial[24].metrics.rxPackets, null);
  const next = await collect();
  assert.equal(next[24].metrics.rxPackets, 10);
  assert.equal(listeners.size, 0);
});
