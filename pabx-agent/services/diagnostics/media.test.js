const test = require("node:test"),
  assert = require("node:assert/strict");
const { aggregate, pageMedia, quality, fractionPercent } = require("./media");
for (const n of [300, 500, 1000])
  test("aggregate " + n + " channels", () => {
    const channels = Array.from({ length: n }, (_, i) => ({
      id: String(i),
      name: "PJSIP/" + i + "-00000001",
    }));
    const rows = channels.slice(0, n - 10).map((c) => ({
      id: c.id,
      linkedid: String(Math.floor(Number(c.id) / 2)),
      channel: c.name,
      tx: { rttMs: 20, reports: [] },
      rx: null,
    }));
    const bridges = [
      {
        id: "conf",
        name: "ConfBridge 9000",
        technology: "softmix",
        channels: channels.slice(0, 12).map((c) => c.id),
      },
    ];
    const m = aggregate(rows, { channels, bridges }, []);
    assert.equal(m.summary.channels, n);
    assert.equal(m.summary.counts.unknown, 10);
    assert.equal(m.summary.conferences, 1);
    assert.equal(m.sessions.find((s) => s.type === "conference").channels.length, 12);
    assert.equal(pageMedia(m).sessions.length, 20);
    assert.equal(pageMedia(m, { type: "conference" }).total, 1);
  });
test("units and missing", () => {
  assert.equal(fractionPercent(128), 50);
  assert.equal(fractionPercent(256), null);
  assert.equal(quality(null, null, null), "unknown");
  assert.equal(quality(301, null, null), "critical");
});
