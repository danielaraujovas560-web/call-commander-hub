const { randomUUID } = require("node:crypto");
function transitions(before, after) {
  const old = new Map(before.active.map((x) => [x.id, x])),
    events = [];
  for (const x of after.active) {
    const prev = old.get(x.id);
    if (!prev || prev.severity !== x.severity)
      events.push({ type: prev ? "severity" : "opened", incident: x });
  }
  for (const x of after.history) if (old.has(x.id)) events.push({ type: "resolved", incident: x });
  return events;
}
function createNotifier({ env = process.env, transport = fetch } = {}) {
  const enabled = env.DIAGNOSTICS_NOTIFY === "true";
  const targets = [];
  if (enabled && env.DIAGNOSTICS_WEBHOOK_URL) {
    try {
      const u = new URL(env.DIAGNOSTICS_WEBHOOK_URL);
      if (u.protocol === "https:" && !u.username && !u.password)
        targets.push({ kind: "webhook", url: u.href });
    } catch {}
  }
  if (
    enabled &&
    /^\d+:[A-Za-z0-9_-]+$/.test(env.DIAGNOSTICS_TELEGRAM_TOKEN || "") &&
    /^-?\d+$/.test(env.DIAGNOSTICS_TELEGRAM_CHAT || "")
  )
    targets.push({
      kind: "telegram",
      url: "https://api.telegram.org/bot" + env.DIAGNOSTICS_TELEGRAM_TOKEN + "/sendMessage",
    });
  let running = false,
    sent = 0,
    failed = 0,
    dropped = 0;
  const queue = [];
  async function drain() {
    if (running) return;
    running = true;
    try {
      while (queue.length) {
        const { target, event } = queue.shift();
        try {
          const body =
            target.kind === "telegram"
              ? {
                  chat_id: env.DIAGNOSTICS_TELEGRAM_CHAT,
                  text:
                    "PABX " +
                    event.type +
                    ": " +
                    event.incident.label +
                    " (" +
                    event.incident.severity +
                    ")",
                }
              : event;
          const response = await transport(target.url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            redirect: "error",
            signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) throw Error("delivery");
          await response.body?.cancel();
          sent++;
        } catch {
          failed++;
        }
      }
    } finally {
      running = false;
    }
  }
  return {
    publish(events) {
      for (const e of events) {
        const event = { ...e, eventId: randomUUID(), at: Date.now() };
        for (const target of targets) {
          if (queue.length >= 200) {
            dropped++;
            continue;
          }
          queue.push({ target, event });
        }
      }
      void drain();
    },
    snapshot() {
      return {
        enabled,
        channels: targets.map((t) => t.kind),
        sent,
        failed,
        dropped,
        pending: queue.length,
      };
    },
  };
}
module.exports = { transitions, createNotifier };
