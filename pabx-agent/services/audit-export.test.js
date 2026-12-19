const test = require("node:test");
const assert = require("node:assert/strict");
const { exportAudit, csvCell } = require("./audit-export");
const { createAudit } = require("./admin-audit");

const cutoff = "2026-12-14 08:00:00.000";

test("CSV preserves text and neutralizes formula prefixes and control characters", () => {
  for (const value of ["=1+1", " @test", "＋test", "\u200b-test", " \ttext", "\rtext"]) {
    assert.equal(csvCell(value), '"' + "'" + value + '"');
  }
  assert.equal(csvCell('José;"Neto"'), '"José;""Neto"""');
});

test("Export pagination uses one read-only snapshot and one count", async () => {
  const rows = Array.from({ length: 125 }, (_, i) => ({
    id: i,
    actor_name: "=fixture",
    action: "auth.login",
  }));
  const calls = [];
  let snapshot;
  const conn = {
    async query(sql, args) {
      calls.push(sql);
      if (sql.startsWith("START TRANSACTION")) snapshot = rows.slice();
      if (sql.includes("NOW(3)")) return [[{ at: cutoff }]];
      if (sql.startsWith("SELECT COUNT")) return [[{ total: snapshot.length }]];
      if (sql.startsWith("SELECT a.id")) {
        assert.deepEqual(args.slice(0, -2), ["fixture", "fixture", "fixture", cutoff, 7, cutoff]);
        const [limit, offset] = args.slice(-2);
        const page = snapshot.slice(offset, offset + limit);
        rows.splice(0, 100);
        return [page];
      }
      return [[]];
    },
    async commit() {
      calls.push("COMMIT");
    },
    async rollback() {
      calls.push("ROLLBACK");
    },
    release() {
      calls.push("RELEASE");
    },
  };
  const audit = createAudit({
    dev: true,
    pool: {
      async query(sql) {
        assert.match(sql, /^(CREATE|ALTER) TABLE (IF NOT EXISTS )?audit_admin_events_dev/);
      },
      async getConnection() {
        return conn;
      },
    },
  });
  const file = await exportAudit(audit, { actor: "fixture", days: 7, page: 6 }, "csv");
  assert.equal(file.count, 125);
  assert.match(Buffer.from(file.content, "base64").toString(), /'=fixture/);
  assert.equal(calls[0], "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
  assert.equal(calls[1], "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
  assert.equal(calls.filter((sql) => sql.startsWith("SELECT COUNT")).length, 1);
  assert.deepEqual(calls.slice(-2), ["COMMIT", "RELEASE"]);
});

test("Export refuses over-limit or incomplete reads without sending a partial file", async () => {
  for (const [total, status] of [
    [1001, 422],
    [1, undefined],
  ]) {
    const audit = {
      withExportSnapshot: (read) => read(cutoff, async () => ({ total, items: [] })),
    };
    await assert.rejects(exportAudit(audit, {}, "csv"), (e) => e.status === status && !!e.message);
  }
});

test("XLSX stores formula-like names as text", async (t) => {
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
  const actor = "=fixture";
  const audit = {
    withExportSnapshot: (read) =>
      read(cutoff, async () => ({
        total: 1,
        items: [{ actor_name: actor, action: "auth.login", created_at: cutoff }],
      })),
  };
  const file = await exportAudit(audit, {}, "xlsx");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(file.content, "base64"));
  const cell = book.getWorksheet("Auditoria").getCell("B2");
  assert.equal(cell.type, ExcelJS.ValueType.String);
  assert.equal(cell.value, actor);
});
