const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

// Only fingerprints, random identifiers and Unix expiry times. Separate DB per agent.
function openState(filename) {
  const { DatabaseSync } = require("node:sqlite");
  if (filename !== ":memory:") {
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    fs.closeSync(fs.openSync(filename, "a", 0o600));
  }
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA busy_timeout=250;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS spent (key TEXT PRIMARY KEY, expiry INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS spent_expiry ON spent(expiry)`);
  const put = db.prepare("INSERT OR IGNORE INTO spent VALUES (?,?)");
  const get = db.prepare("SELECT 1 FROM spent WHERE key=?");
  const sweep = db.prepare("DELETE FROM spent WHERE expiry < ?");
  let last = -Infinity;
  return {
    consume(key, expiry) {
      const now = Math.floor(Date.now() / 1000);
      if (!Number.isSafeInteger(expiry) || expiry < now) return false;
      if (now - last >= 30) {
        sweep.run(now);
        last = now;
      }
      return put.run(key, expiry).changes === 1;
    },
    revoked: (fingerprint) => !!get.get("logout:" + fingerprint),
    close: () => db.close(),
  };
}
let instance;
function state() {
  const { defaultPath } = require("./diagnostics/alert-store");
  return (instance ??= openState(path.join(path.dirname(defaultPath()), "session-state.sqlite")));
}
const fingerprint = (token) => createHash("sha256").update(token).digest("hex");
module.exports = { openState, state, fingerprint };
