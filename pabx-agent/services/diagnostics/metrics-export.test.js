const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildFile, createMetricHistory, parseFilters } = require("./metrics-export");

const now = Date.parse("2026-12-16T12:00:00Z");
function sample(at) {
  return {
    sampledAt: new Date(at).toISOString(),
    system: {
      hostname: "private-fixture",
      cpuPercent: 12.5,
      memoryTotalBytes: 100,
      memoryFreeBytes: 30,
    },
    infrastructure: { memory: { available: 60 } },
    amiLatencyMs: 0,
    ari: { latencyMs: null },
    asterisk: { activeCalls: 0 },
    database: { latencyMs: 5 },
    databaseDetails: { status: { Threads_connected: 2 }, qps: 3.5 },
    media: {
      sessions: [
        { id: "private-call-id", lossPercent: 0 },
        { lossPercent: 4, jitterMs: 7 },
      ],
    },
  };
}

test("History bounds samples, filters by UTC and keeps only aggregate columns", () => {
  const history = createMetricHistory();
  for (let i = 245; i >= 0; i--) history.record(sample(now - i * 15000));
  history.record(sample(now));
  assert.equal(history.select({ group: "all", minutes: 60 }, now).rows.length, 240);
  assert.equal(history.select({ group: "all", minutes: 30 }, now).rows.length, 121);
  const host = history.select({ group: "host", minutes: 5 }, now);
  assert.deepEqual(host.rows.at(-1), ["2026-12-16T12:00:00.000Z", 12.5, 40, null]);
  const phone = history.select({ group: "telephony", minutes: 10 }, now);
  assert.deepEqual(phone.rows.at(-1).slice(1), [0, null, 0, 4, 7]);
  assert.doesNotMatch(JSON.stringify(phone), /private/);
  assert.equal(history.select({ group: "all", minutes: 5 }, now + 6 * 60000).rows.length, 0);

  const range = createMetricHistory();
  range.record(sample(now - 10 * 60000));
  range.record(sample(now));
  assert.equal(range.select({ group: "host", minutes: 5 }, now).rows.length, 1);
  assert.equal(range.select({ group: "host", minutes: 10 }, now).rows.length, 2);
});

test("Export validates filters and writes CSV decimals, empty cells and UTC", async () => {
  for (const filters of [
    { format: "pdf", group: "all", minutes: "15" },
    { format: "csv", group: ["host"], minutes: "15" },
    { format: "csv", group: "host", minutes: "120" },
  ])
    assert.throws(
      () => parseFilters(filters),
      (error) => error.status === 400,
    );
  const filters = parseFilters({ format: "csv", group: "host", minutes: "5" });
  const history = createMetricHistory();
  history.record(sample(now));
  const file = await buildFile(history.select(filters, now), filters.format, now);
  assert.equal(file.count, 1);
  assert.match(file.filename, /\.csv$/);
  const content = Buffer.from(file.content, "base64").toString("utf8");
  assert.match(content, /2026-12-16T12:00:00\.000Z";"12,5";"40";""/);
  assert.doesNotMatch(content, /Latência|private/);
});

test("Excel keeps values numeric and preserves missing data", async (t) => {
  let ExcelJS;
  try {
    ExcelJS = require("exceljs");
  } catch (error) {
    if (
      error.code === "MODULE_NOT_FOUND" &&
      error.message.startsWith("Cannot find module 'exceljs'")
    )
      return t.skip("Agent dependencies are required");
    throw error;
  }
  const history = createMetricHistory();
  for (let i = 239; i >= 0; i--) history.record(sample(now - i * 15000));
  const [file, csv] = await Promise.all(
    ["xlsx", "csv"].map((format) =>
      buildFile(
        history.select(parseFilters({ group: "host", minutes: "60", format }), now),
        format,
        now,
      ),
    ),
  );
  assert.equal(file.count, 240);
  assert.equal(csv.count, 240);
  assert.equal(Buffer.from(csv.content, "base64").toString().split("\r\n").length, 241);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(file.content, "base64"));
  const sheet = workbook.getWorksheet("Métricas");
  assert.equal(sheet.rowCount, 241);
  assert.equal(sheet.getCell("B241").value, 12.5);
  assert.equal(sheet.getCell("D2").value, null);
});
