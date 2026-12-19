const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { openStore } = require("./alert-store"),
  { createEngine } = require("./alerts");
test("SQLite restores active incident and acknowledgement across reopen", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pabx-alert-"));
  try {
    const file = path.join(dir, "alerts.sqlite"),
      e = createEngine(),
      now = Date.now();
    for (let n = 0; n < 3; n++)
      e.ingest(
        [{ key: "cpu", label: "CPU", at: now + n, value: 90, warning: 80, critical: 95 }],
        now + n,
      );
    assert.equal(e.acknowledge(1, "admin"), true);
    let db = openStore(file);
    db.save(e.exportState());
    db.close();
    db = openStore(file);
    const next = createEngine();
    next.restore(db.load());
    assert.equal(next.snapshot().active[0].acknowledgedBy, "admin");
    for (let n = 3; n < 6; n++)
      next.ingest(
        [{ key: "cpu", label: "CPU", at: now + n, value: 0, warning: 80, critical: 95 }],
        now + n,
      );
    assert.equal(next.snapshot().activeCount, 0);
    assert.equal(next.snapshot().history.length, 1);
    db.save(next.exportState());
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("retention removes old resolved incidents", () => {
  const e = createEngine({ confirm: 1, retention: 10 });
  e.ingest([{ key: "x", label: "X", at: 1, value: 9, warning: 5, critical: 8 }], 1);
  e.ingest([{ key: "x", label: "X", at: 2, value: 0, warning: 5, critical: 8 }], 2);
  e.ingest([], 20);
  assert.equal(e.snapshot().history.length, 0);
});
