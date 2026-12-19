const test = require("node:test"),
  assert = require("node:assert/strict");
const { createTracker } = require("./trunk-history");
test("deduplicates qualify samples and counts active channels", () => {
  const track = createTracker(),
    at = Date.now();
  const data = {
    status: "online",
    sampledAt: new Date(at).toISOString(),
    rows: [
      { endpoint: "t1", status: "online", contacts: [{ status: "Reachable", latencyMs: 20 }] },
    ],
  };
  let r = track(data, [{ channel: "PJSIP/t1-00000001" }], at).rows[0].monitor;
  assert.equal(r.activeChannels, 1);
  r = track(data, [], at + 15000).rows[0].monitor;
  assert.equal(r.knownSamples, 1);
  assert.equal(r.peakChannels, 1);
  assert.equal(r.activeChannels, 0);
  assert.equal(r.availability, 100);
});
test("unknown samples are not downtime", () => {
  const track = createTracker(),
    at = Date.now();
  const data = {
    status: "online",
    sampledAt: new Date(at).toISOString(),
    rows: [{ endpoint: "t1", status: "unavailable", contacts: [] }],
  };
  const m = track(data, null, at).rows[0].monitor;
  assert.equal(m.availability, null);
  assert.equal(m.activeChannels, null);
  assert.equal(m.unknownSamples, 1);
});

test("counts distinct linkedids without guessing missing identifiers", () => {
  const track = createTracker(),
    at = Date.now(),
    data = {
      status: "online",
      sampledAt: new Date(at).toISOString(),
      rows: [{ endpoint: "t1", status: "online", contacts: [] }],
    };
  const rows = [
    { channel: "PJSIP/t1-00000001", linkedid: "a" },
    { channel: "PJSIP/t1-00000002", linkedid: "a" },
  ];
  let m = track(data, rows, at).rows[0].monitor;
  assert.equal(m.activeCalls, 1);
  assert.equal(m.activeChannels, 2);
  m = track(data, [{ name: "PJSIP/t1-00000003", id: "b" }], at + 15000).rows[0].monitor;
  assert.equal(m.activeCalls, null);
  assert.equal(m.peakCalls, 1);
});
