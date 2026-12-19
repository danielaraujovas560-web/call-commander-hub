const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  parseMemory,
  parseNetwork,
  parseTasks,
  parseStat,
  processUptime,
} = require("./infrastructure");
test("memory distinguishes missing and zero swap", () => {
  assert.equal(parseMemory("").swapTotal, null);
  assert.equal(parseMemory("SwapTotal: 0 kB").swapTotal, 0);
});
test("network counters", () =>
  assert.equal(parseNetwork("lo: 10 2 0 0 0 0 0 0 20 3 0 0 0 0 0 0")[0].tx, 20));
test("taskprocessors parse CLI and reject missing header", () => {
  assert.equal(parseTasks("error"), null);
  assert.equal(
    parseTasks([
      "Processor Processed In Queue Max Depth Low water High water",
      "abc 20 0 3 450 500 0 20",
    ])[0].peak,
    3,
  );
});
test("stat handles spaces in comm", () => {
  const a = Array(20).fill("0");
  a[11] = "10";
  a[12] = "20";
  a[19] = "99";
  assert.deepEqual(parseStat("1 (a b) " + a.join(" ")), { ticks: 30, start: 99 });
});

test("process uptime uses kernel clock ticks", () => {
  assert.equal(processUptime(500, 100, 20), 15);
  assert.equal(processUptime(500, null, 20), null);
  assert.equal(processUptime(500, 100, 2), null);
});
