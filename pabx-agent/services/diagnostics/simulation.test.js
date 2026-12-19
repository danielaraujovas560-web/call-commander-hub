const test = require("node:test"),
  assert = require("node:assert/strict");
const { simulate } = require("./simulation");
for (const count of [50, 300, 500, 1000, 2000])
  test("simulation " + count, () => {
    const r = simulate({ count });
    assert.equal(r.media.summary.channels, count);
    assert.equal(r.simulated, true);
    assert.ok(r.media.sessions.length <= 20);
    assert.ok(r.media.summary.conferences > 0);
    assert.ok(r.media.summary.counts.critical > 0);
    const clean = simulate({ count, conferences: "false", problems: "false" });
    assert.equal(clean.media.summary.conferences, 0);
    assert.equal(clean.media.summary.counts.critical, 0);
  });

test("simulation metrics are classified before aggregation", () => {
  const r = simulate({ count: 300 });
  assert.ok(r.media.summary.counts.warning > 0);
  assert.ok(r.media.summary.counts.poor > 0);
  assert.ok(r.media.summary.partial < 300);
  assert.equal(r.media.summary.partial, r.media.summary.counts.unknown);
});
