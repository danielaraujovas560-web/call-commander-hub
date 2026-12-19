const test = require("node:test"),
  assert = require("node:assert/strict");
const { transitions, createNotifier } = require("./alert-notifications"),
  { runScenario } = require("./alert-simulation");
test("synthetic lifecycle and restore", () => {
  const s = runScenario().steps;
  assert.equal(s[0].active[0].severity, "warning");
  assert.equal(s[1].active[0].severity, "critical");
  assert.ok(s[3].active[0].acknowledgedAt);
  assert.equal(s[4].active.length, 0);
  assert.ok(s[4].history[0].resolvedAt);
});
test("transitions deduplicate and ignore acknowledgement", () => {
  const a = { id: 1, severity: "warning" },
    c = { ...a, severity: "critical" },
    state = (active, history = []) => ({ active, history });
  assert.equal(transitions(state([]), state([a]))[0].type, "opened");
  assert.equal(transitions(state([a]), state([{ ...a, acknowledgedAt: 1 }])).length, 0);
  assert.equal(transitions(state([a]), state([c]))[0].type, "severity");
  assert.equal(transitions(state([c]), state([], [c]))[0].type, "resolved");
  assert.equal(transitions(state([], [c]), state([], [c])).length, 0);
});
test("disabled transport never sends; enabled mocked webhook sends", async () => {
  let calls = 0;
  const transport = async () => {
    calls++;
    return { ok: true };
  };
  const event = { type: "opened", incident: { label: "CPU", severity: "warning" } };
  createNotifier({ env: {}, transport }).publish([event]);
  assert.equal(calls, 0);
  const n = createNotifier({
    env: { DIAGNOSTICS_NOTIFY: "true", DIAGNOSTICS_WEBHOOK_URL: "https://example.invalid/hook" },
    transport,
  });
  n.publish([event]);
  await new Promise((r) => setImmediate(r));
  assert.equal(calls, 1);
  assert.equal(n.snapshot().sent, 1);
});
