const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
function openStore(filename) {
  const { DatabaseSync } = require("node:sqlite");
  if (filename !== ":memory:") {
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    const fd = fs.openSync(filename, "a", 0o600);
    fs.closeSync(fd);
  }
  const db = new DatabaseSync(filename);
  db.exec(
    "PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS alert_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL)",
  );
  const get = db.prepare("SELECT payload FROM alert_state WHERE id=1"),
    put = db.prepare(
      "INSERT INTO alert_state(id,payload) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
    );
  return {
    load() {
      const row = get.get();
      return row ? JSON.parse(row.payload) : null;
    },
    save(state) {
      put.run(JSON.stringify(state));
    },
    close() {
      db.close();
    },
  };
}
function defaultPath() {
  const scope = process.env.DIAGNOSTICS_SIMULATION === "true" ? "dev" : "prod";
  const port = String(process.env.PORT || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(
    process.env.DIAGNOSTICS_STATE_DIR || path.join(os.homedir(), ".local", "state", "pabx-agent"),
    scope + "-" + port,
    "alerts.sqlite",
  );
}
module.exports = { openStore, defaultPath };
