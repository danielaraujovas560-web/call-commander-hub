const path = require("node:path"),
  { randomUUID, createHash } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite"),
  fs = require("node:fs");
const { defaultPath } = require("./alert-store"),
  { safePost, urlCheck } = require("./notification-http"),
  { createNotificationBaileys } = require("./notification-baileys");
const { createRepository } = require("./notification-settings-db");
const MAX_PENDING = 1000;
const DAY = 86400000;
const DELIVERY_FAILED = "Falha na entrega";
const destinationKey = (value) => "sha256:" + createHash("sha256").update(value).digest("hex");
const defaults = () => ({
  monitorEnabled:
    process.env.DIAGNOSTICS_ALERTS === "true" ||
    (process.env.DIAGNOSTICS_ALERTS !== "false" && process.env.DIAGNOSTICS_SIMULATION === "true"),
  notificationsEnabled: false,
  minSeverity: "warning",
  events: { opened: true, severity: true, resolved: true },
  webhook: { enabled: false, url: "", method: "POST", headers: {}, template: "" },
  telegram: { enabled: false, token: "", chats: "" },
  baileys: { enabled: false, phones: "" },
});
const split = (s) =>
  String(s || "")
    .split(/[,;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 10);
const safeConfig = (c) => ({
  ...c,
  webhook: {
    ...c.webhook,
    headers: {},
    headersConfigured: Object.keys(c.webhook.headers).length > 0,
  },
  telegram: { ...c.telegram, token: "", tokenConfigured: !!c.telegram.token },
});
function validate(prev, input) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Configuração inválida");
  const bool = (v, k) => {
    if (typeof v !== "boolean") throw Error(k + " inválido");
    return v;
  };
  const str = (v, k, max = 1024) => {
    if (typeof v !== "string" || v.length > max) throw Error(k + " inválido");
    return v.trim();
  };
  const c = structuredClone(prev);
  for (const key of Object.keys(input))
    if (
      ![
        "monitorEnabled",
        "notificationsEnabled",
        "minSeverity",
        "events",
        "webhook",
        "telegram",
        "baileys",
      ].includes(key)
    )
      throw Error("Campo não permitido");
  if (input.monitorEnabled !== undefined)
    c.monitorEnabled = bool(input.monitorEnabled, "monitorEnabled");
  if (input.notificationsEnabled !== undefined)
    c.notificationsEnabled = bool(input.notificationsEnabled, "notificationsEnabled");
  if (input.minSeverity !== undefined) {
    if (!["warning", "critical"].includes(input.minSeverity)) throw Error("Gravidade inválida");
    c.minSeverity = input.minSeverity;
  }
  if (input.events !== undefined) {
    for (const [k, v] of Object.entries(input.events)) {
      if (!["opened", "severity", "resolved"].includes(k)) throw Error("Evento inválido");
      c.events[k] = bool(v, k);
    }
  }
  for (const k of ["webhook", "telegram", "baileys"]) {
    if (input[k] !== undefined) {
      if (!input[k] || typeof input[k] !== "object") throw Error("Canal inválido");
      for (const [field, value] of Object.entries(input[k])) {
        if (field === "enabled") c[k].enabled = bool(value, k);
        else if (k === "webhook" && field === "url") {
          const v = str(value, field, 2048);
          if (v) urlCheck(v);
          c.webhook.url = v;
        } else if (k === "webhook" && field === "method") {
          if (!["POST", "PUT"].includes(value)) throw Error("Método inválido");
          c.webhook.method = value;
        } else if (k === "webhook" && field === "headers") {
          if (value === null) c.webhook.headers = {};
          else {
            if (
              !value ||
              typeof value !== "object" ||
              Array.isArray(value) ||
              Object.keys(value).length > 8
            )
              throw Error("Headers inválidos");
            for (const [h, v] of Object.entries(value))
              if (
                !/^[a-zA-Z0-9-]{1,50}$/.test(h) ||
                /^(host|cookie|content-length|transfer-encoding|connection|content-type)$/i.test(
                  h,
                ) ||
                typeof v !== "string" ||
                v.length > 1024 ||
                /[\r\n]/.test(v)
              )
                throw Error("Header inválido");
            c.webhook.headers = value;
          }
        } else if (k === "webhook" && field === "template")
          c.webhook.template = str(value, field, 4000);
        else if (k === "telegram" && field === "token") {
          const v = str(value, field, 200);
          if (v && !/^\d+:[a-zA-Z0-9_-]+$/.test(v)) throw Error("Token inválido");
          if (v) c.telegram.token = v;
        } else if (k === "telegram" && field === "clearToken" && value === true)
          c.telegram.token = "";
        else if (k === "telegram" && field === "chats") {
          const v = str(value, field, 1000);
          if (split(v).some((x) => !/^-?\d+$/.test(x))) throw Error("Chat ID inválido");
          c.telegram.chats = v;
        } else if (k === "baileys" && field === "phones") {
          const v = str(value, field, 1000);
          if (split(v).some((x) => !/^\+?\d{10,15}$/.test(x.replace(/[\s()-]/g, ""))))
            throw Error("Telefone inválido");
          c.baileys.phones = v;
        } else throw Error("Campo do canal não permitido");
      }
    }
  }
  return c;
}
function render(event, template) {
  const i = event.incident || {},
    vars = {
      hostname: require("node:os").hostname(),
      event: event.type,
      severity: i.severity || "",
      incident: i.label || "",
      value: i.value ?? "",
      threshold: i.threshold ?? "",
      peak: i.peak ?? "",
      duration: i.durationMs ?? "",
      timestamp: new Date(event.at).toISOString(),
      message: i.label || "",
    };
  const msg = template || "PABX: {{event}} • {{incident}} • {{severity}}";
  return msg
    .replace(/{{\s*(\w+)\s*}}/g, (_, key) => String(Object.hasOwn(vars, key) ? vars[key] : ""))
    .slice(0, 4000);
}
function createService({
  filename = path.join(path.dirname(defaultPath()), "notifications.sqlite"),
  sender = null,
  baileys = null,
  clock = Date.now,
  repository = createRepository(require("../../config/db")),
  onMonitorChange = () => {},
} = {}) {
  let db = null,
    config = defaults(),
    worker = null,
    settingsWorker = null,
    busy = false;
  let nextMaintenance = 0,
    dropped = 0;
  const dirname = path.dirname(filename);
  function init() {
    if (db) return;
    if (filename !== ":memory:") {
      fs.mkdirSync(dirname, { recursive: true, mode: 0o700 });
      fs.closeSync(fs.openSync(filename, "a", 0o600));
    }
    const store = new DatabaseSync(filename);
    try {
      store.exec(`PRAGMA busy_timeout=3000;
       CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY,created INTEGER NOT NULL,event TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY,event_id TEXT NOT NULL,channel TEXT NOT NULL,destination TEXT NOT NULL,state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL,last_error TEXT);
       CREATE TABLE IF NOT EXISTS event_reads (event_id TEXT NOT NULL,user_id TEXT NOT NULL,PRIMARY KEY(event_id,user_id));
       CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries(state,next_at);
       CREATE INDEX IF NOT EXISTS deliveries_event ON deliveries(event_id);
     `);
      store.function("destination_key", destinationKey);
      store.exec(`UPDATE deliveries SET destination=destination_key(destination)
       WHERE channel='webhook' AND (length(destination)<>71 OR substr(destination,1,7)<>'sha256:');`);
      store
        .prepare(
          "UPDATE deliveries SET last_error=? WHERE last_error IS NOT NULL AND last_error<>?",
        )
        .run(DELIVERY_FAILED, DELIVERY_FAILED);
      db = store;
    } catch (error) {
      store.close();
      throw error;
    }
    if (!baileys) baileys = createNotificationBaileys({ root: dirname });
  }
  function maintain() {
    const now = clock();
    if (now < nextMaintenance) return;
    db.exec("BEGIN");
    try {
      db.prepare(
        `UPDATE deliveries SET state='cancelled',last_error=NULL,next_at=?
       WHERE state='pending' AND event_id IN (SELECT id FROM events WHERE created<?)`,
      ).run(now, now - DAY);
      db.prepare(
        `UPDATE deliveries SET state='cancelled',last_error=NULL,next_at=?
       WHERE id IN (SELECT id FROM deliveries WHERE state='pending'
       ORDER BY next_at,id LIMIT -1 OFFSET ?)`,
      ).run(now, MAX_PENDING);
      db.prepare("DELETE FROM deliveries WHERE state<>'pending' AND next_at<?").run(now - 30 * DAY);
      const expired = db
        .prepare(
          "SELECT id FROM events WHERE id NOT IN (SELECT event_id FROM deliveries WHERE state='pending') ORDER BY created DESC,id DESC LIMIT -1 OFFSET 500",
        )
        .all();
      const deleteReads = db.prepare("DELETE FROM event_reads WHERE event_id=?");
      const deleteDeliveries = db.prepare("DELETE FROM deliveries WHERE event_id=?");
      const deleteEvent = db.prepare("DELETE FROM events WHERE id=?");
      for (const row of expired) {
        deleteReads.run(row.id);
        deleteDeliveries.run(row.id);
        deleteEvent.run(row.id);
      }
      db.exec("COMMIT");
      nextMaintenance = now + 60000;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function settings() {
    init();
    return safeConfig(structuredClone(config));
  }
  function fromStored(loaded) {
    const next = defaults();
    if (loaded.details) {
      for (const key of [
        "notificationsEnabled",
        "minSeverity",
        "events",
        "webhook",
        "telegram",
        "baileys",
      ]) {
        if (loaded.details[key] !== undefined) next[key] = loaded.details[key];
      }
    }
    if (loaded.monitorEnabled !== null) next.monitorEnabled = loaded.monitorEnabled;
    return next;
  }
  async function refresh() {
    init();
    const next = fromStored(await repository.load());
    const changed = config.monitorEnabled !== next.monitorEnabled;
    config = next;
    if (changed) onMonitorChange(config.monitorEnabled);
    return settings();
  }
  async function save(input, transaction) {
    init();
    let next;
    if (transaction) {
      next = await repository.save(null, {
        merge(previous) {
          try {
            return validate(fromStored(previous), input);
          } catch (error) {
            throw Object.assign(Error("Configuração inválida."), { status: 400 });
          }
        },
        async stage(conn, previous, saved) {
          const changes = require("../audit-snapshots").notificationDiff(
            fromStored(previous),
            saved,
          );
          if (!changes) throw Error("Projeção indisponível");
          await transaction.stage(conn, changes);
        },
      });
      transaction.committed();
    } else {
      next = validate(config, input);
      await repository.save(next);
    }
    const changed = config.monitorEnabled !== next.monitorEnabled;
    config = next;
    if (!next.notificationsEnabled)
      db.prepare("UPDATE deliveries SET state='cancelled' WHERE state='pending'").run();
    if (changed) onMonitorChange(next.monitorEnabled);
    return settings();
  }
  function baileyState() {
    init();
    return baileys.state();
  }
  async function connect() {
    init();
    return baileys.connect();
  }
  async function disconnect() {
    init();
    return baileys.disconnect();
  }
  function recipients(channel, settings = config) {
    const c = settings[channel];
    if (!c?.enabled) return [];
    if (channel === "webhook") return c.url ? [c.url] : [];
    if (channel === "telegram") return c.token ? [...new Set(split(c.chats))] : [];
    return [...new Set(split(c.phones))];
  }
  function enqueue(events) {
    init();
    maintain();
    const insert = db.prepare("INSERT INTO events(id,created,event) VALUES(?,?,?)");
    const delivery = db.prepare(
      "INSERT INTO deliveries(id,event_id,channel,destination,state,next_at) VALUES(?,?,?,?,?,?)",
    );
    let skipped = 0;
    db.exec("BEGIN");
    try {
      let pending = db
        .prepare("SELECT count(*) AS n FROM deliveries WHERE state='pending'")
        .get().n;
      for (const e of events) {
        const event = { ...e, eventId: randomUUID(), at: clock() };
        insert.run(event.eventId, event.at, JSON.stringify(event));
        if (
          !config.notificationsEnabled ||
          !config.events[e.type] ||
          (config.minSeverity !== "warning" && e.incident.severity !== "critical")
        )
          continue;
        for (const channel of ["webhook", "telegram", "baileys"]) {
          for (const target of recipients(channel)) {
            if (pending >= MAX_PENDING) {
              skipped++;
              continue;
            }
            const destination = channel === "webhook" ? destinationKey(target) : target;
            delivery.run(randomUUID(), event.eventId, channel, destination, "pending", event.at);
            pending++;
          }
        }
      }
      db.exec("COMMIT");
      dropped += skipped;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function inbox(user) {
    init();
    const rows = db
      .prepare(
        "SELECT e.id,e.created,e.event,(r.event_id IS NOT NULL) AS read FROM events e LEFT JOIN event_reads r ON r.event_id=e.id AND r.user_id=? ORDER BY e.created DESC LIMIT 50",
      )
      .all(String(user));
    return {
      items: rows.map((r) => ({
        id: r.id,
        createdAt: r.created,
        read: !!r.read,
        ...JSON.parse(r.event),
      })),
      unread: db
        .prepare(
          "SELECT count(*) AS n FROM events e LEFT JOIN event_reads r ON r.event_id=e.id AND r.user_id=? WHERE r.event_id IS NULL",
        )
        .get(String(user)).n,
    };
  }
  function markRead(id, user) {
    init();
    if (!db.prepare("SELECT id FROM events WHERE id=?").get(id)) return false;
    db.prepare("INSERT OR IGNORE INTO event_reads(event_id,user_id) VALUES(?,?)").run(
      id,
      String(user),
    );
    return true;
  }
  function history() {
    init();
    return db
      .prepare(
        "SELECT channel,state,attempts,next_at,last_error FROM deliveries ORDER BY next_at DESC LIMIT 50",
      )
      .all()
      .map((r) => ({ ...r, last_error: r.last_error ? DELIVERY_FAILED : null }));
  }
  async function send(channel, destination, event) {
    const msg = render(event, channel === "webhook" ? config.webhook.template : "");
    if (sender) return sender(channel, destination, event, msg);
    if (channel === "webhook") {
      let payload = {
        event: event.type,
        incident: event.incident,
        message: msg,
        id: event.eventId,
      };
      if (config.webhook.template) {
        try {
          payload = JSON.parse(msg);
        } catch {
          payload = { message: msg, event: event.type, incident: event.incident };
        }
      }
      return safePost(destination, payload, config.webhook.headers, config.webhook.method);
    }
    if (channel === "telegram")
      return safePost("https://api.telegram.org/bot" + config.telegram.token + "/sendMessage", {
        chat_id: destination,
        text: msg,
      });
    if (channel === "baileys") return baileys.send(destination, msg);
    throw Error("Canal inválido");
  }
  async function processDue() {
    init();
    if (busy) return;
    busy = true;
    try {
      maintain();
      if (!config.notificationsEnabled) return;
      const due = db
        .prepare(
          "SELECT d.id,d.channel,d.destination,d.attempts,e.event FROM deliveries d JOIN events e ON e.id=d.event_id WHERE d.state='pending' AND d.next_at<=? ORDER BY d.next_at,d.id LIMIT 10",
        )
        .all(clock());
      for (const row of due) {
        if (!config.notificationsEnabled) break;
        const destination = recipients(row.channel).find(
          (target) =>
            (row.channel === "webhook" ? destinationKey(target) : target) === row.destination,
        );
        if (!destination) {
          db.prepare(
            "UPDATE deliveries SET state='cancelled',next_at=?,last_error=NULL WHERE id=? AND state='pending'",
          ).run(clock(), row.id);
          continue;
        }
        try {
          await send(row.channel, destination, JSON.parse(row.event));
          db.prepare(
            "UPDATE deliveries SET state='sent',attempts=attempts+1,last_error=NULL,next_at=? WHERE id=? AND state='pending'",
          ).run(clock(), row.id);
        } catch {
          const attempt = row.attempts + 1;
          db.prepare(
            "UPDATE deliveries SET state=?,attempts=?,next_at=?,last_error=? WHERE id=? AND state='pending'",
          ).run(
            attempt >= 5 ? "failed" : "pending",
            attempt,
            clock() + Math.min(900000, 30000 * 2 ** (attempt - 1)),
            DELIVERY_FAILED,
            row.id,
          );
        }
      }
    } finally {
      busy = false;
    }
  }
  async function testChannel(channel) {
    init();
    if (!["webhook", "telegram", "baileys"].includes(channel) || !config[channel].enabled)
      throw Error("Canal desativado");
    const event = {
      type: "opened",
      eventId: randomUUID(),
      at: clock(),
      incident: {
        label: "TESTE MANUAL - Diagnóstico PABX",
        severity: "warning",
        value: 0,
        threshold: 0,
        peak: 0,
      },
    };
    const destinations = recipients(channel);
    if (!destinations.length || destinations.length > 10)
      throw Error("Destinatários não configurados");
    for (const d of destinations) {
      try {
        await send(channel, d, event);
      } catch {
        throw Error(DELIVERY_FAILED);
      }
    }
    return { ok: true, count: destinations.length };
  }
  async function start() {
    init();
    if (worker) return;
    try {
      await refresh();
    } catch {
      config = defaults();
    }
    onMonitorChange(config.monitorEnabled);
    worker = setInterval(() => {
      void processDue().catch(() => {});
    }, 5000);
    worker.unref?.();
    settingsWorker = setInterval(() => {
      void refresh().catch(() => {});
    }, 30000);
    settingsWorker.unref?.();
    if (config.baileys.enabled) void baileys.connect().catch(() => {});
  }
  function stop() {
    clearInterval(worker);
    clearInterval(settingsWorker);
    worker = null;
    settingsWorker = null;
  }
  function snapshot() {
    init();
    return {
      enabled: config.notificationsEnabled,
      channels: ["webhook", "telegram", "baileys"].filter((k) => config[k].enabled),
      pending: db.prepare("SELECT count(*) AS n FROM deliveries WHERE state='pending'").get().n,
      sent: db.prepare("SELECT count(*) AS n FROM deliveries WHERE state='sent'").get().n,
      failed: db.prepare("SELECT count(*) AS n FROM deliveries WHERE state='failed'").get().n,
      dropped,
    };
  }
  return {
    init,
    settings,
    refresh,
    save,
    enqueue,
    inbox,
    markRead,
    history,
    testChannel,
    processDue,
    start,
    stop,
    snapshot,
    baileyState,
    connect,
    disconnect,
  };
}
module.exports = { createService, validate, render };
