const { metrics } = require("./alert-policy");
const finite = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const percent = (used, total) =>
  finite(used) && finite(total) && total > 0 ? (100 * used) / total : null;
function observations(s, policy) {
  const out = [],
    at = Date.parse(s.sampledAt);
  const add = (key, label, value, time = at) => {
    const metric = key.split(":")[0];
    const limits = policy?.thresholds[metric] ?? metrics[metric];
    out.push({
      key,
      label,
      value: finite(value) ? value : null,
      warning: limits?.warning ?? 1,
      critical: limits?.critical ?? 1,
      margin: limits?.margin ?? 0,
      confirm: policy?.confirmSamples,
      recover: policy?.recoverySamples,
      at: time,
    });
  };
  const status = (key, label, v) =>
    add(key, label, v === "online" ? 0 : v === "unavailable" ? 1 : null);
  const sys = s.system || {},
    infra = s.infrastructure,
    db = s.databaseDetails;
  add("cpu", "CPU (%)", sys.cpuPercent);
  add(
    "ram",
    "RAM (%)",
    finite(infra?.memory?.available)
      ? percent(sys.memoryTotalBytes - infra.memory.available, sys.memoryTotalBytes)
      : null,
  );
  add(
    "disk",
    "Disco (%)",
    sys.disk ? percent(sys.disk.totalBytes - sys.disk.availableBytes, sys.disk.totalBytes) : null,
  );
  add(
    "db.connections",
    "MariaDB conexões (%)",
    percent(db?.status?.Threads_connected, db?.limit),
    db?.sampledAt,
  );
  status("db.status", "MariaDB: acesso indisponível", s.database?.status);
  status("ami.status", "AMI: acesso indisponível", s.asterisk?.status);
  status("ari.status", "ARI: acesso indisponível", s.ari?.status);
  add("ami.latency", "Latência AMI (ms)", s.amiLatencyMs);
  add("ari.latency", "Latência ARI (ms)", s.ari?.latencyMs);
  for (const p of infra?.processes || [])
    add(
      "fd:" + p.service,
      "Descritores " + p.service + " (%)",
      percent(p.fds, p.fdLimit),
      infra.sampledAt,
    );
  const tasks = infra?.taskprocessors;
  if (tasks)
    for (const t of tasks.rows)
      add("task:" + t.name, "Fila " + t.name + " (%)", percent(t.queued, t.high), tasks.sampledAt);
  if (s.trunks?.status === "online")
    for (const t of s.trunks.rows) {
      const last = t.monitor?.history?.at(-1);
      if (!last) continue;
      add("trunk:" + t.endpoint, "Latência " + t.endpoint + " (ms)", last.latencyMs, last.at);
      add(
        "trunk.down:" + t.endpoint,
        "Tronco " + t.endpoint + " indisponível",
        last.state === "down" ? 1 : last.state === "up" ? 0 : null,
        last.at,
      );
    }
  // Aggregate RTP observations to avoid unbounded per-call incident cardinality.
  for (const [key, label, field] of [
    ["rtp.loss", "Perda RTP máxima (%)", "lossPercent"],
    ["rtp.jitter", "Jitter RTP máximo (ms)", "jitterMs"],
  ]) {
    const values = (s.media?.sessions || []).map((r) => r[field]).filter(finite);
    add(key, label, values.length ? Math.max(...values) : null);
  }
  return out;
}
function createEngine({
  confirm = 3,
  maxKeys = 10000,
  maxHistory = 200,
  maxGap = 120000,
  retention = 30 * 86400000,
} = {}) {
  const states = new Map(),
    history = [];
  let sequence = 0,
    lastAt = null;
  function ingest(rows, now = Date.now()) {
    const seen = new Set();
    for (const r of rows) {
      if (!Number.isFinite(r.at) || seen.has(r.key)) continue;
      seen.add(r.key);
      let st = states.get(r.key);
      if (!st) {
        if (states.size >= maxKeys) continue;
        st = { at: -Infinity, count: 0, level: null, incident: null };
        states.set(r.key, st);
      }
      if (r.at <= st.at) continue;
      const signature = [r.warning, r.critical, r.margin, r.confirm, r.recover].join("|");
      if (r.at - st.at > maxGap || st.signature !== signature) {
        st.count = 0;
        st.level = null;
      }
      st.signature = signature;
      st.at = r.at;
      if (!finite(r.value)) {
        st.count = 0;
        st.level = null;
        continue;
      }
      const margin = r.margin ?? 0;
      const critical = r.critical - (st.incident?.severity === "critical" ? margin : 0);
      const warning = r.warning - (st.incident ? margin : 0);
      const level = r.value >= critical ? "critical" : r.value >= warning ? "warning" : "normal";
      if (st.level === level) {
        st.count++;
        st.peak = Math.max(st.peak, r.value);
      } else {
        st.level = level;
        st.count = 1;
        st.since = r.at;
        st.peak = r.value;
      }
      if (st.incident) {
        st.incident.lastSeenAt = r.at;
        st.incident.value = r.value;
        st.incident.peak = Math.max(st.incident.peak, r.value);
      }
      const recovering =
        st.incident &&
        (level === "normal" || (st.incident.severity === "critical" && level === "warning"));
      if (st.count < (recovering ? (r.recover ?? confirm) : (r.confirm ?? confirm))) continue;
      if (level === "normal") {
        if (st.incident) {
          history.unshift({
            ...st.incident,
            resolvedAt: r.at,
            durationMs: r.at - st.incident.startedAt,
          });
          history.length = Math.min(history.length, maxHistory);
          st.incident = null;
        }
      } else if (!st.incident)
        st.incident = {
          id: ++sequence,
          key: r.key,
          label: r.label,
          severity: level,
          startedAt: st.since,
          confirmedAt: r.at,
          lastSeenAt: r.at,
          value: r.value,
          peak: st.peak,
          threshold: level === "critical" ? r.critical : r.warning,
        };
      else {
        st.incident.severity = level;
        st.incident.threshold = level === "critical" ? r.critical : r.warning;
      }
    }
    for (const [key, st] of states)
      if (!seen.has(key)) {
        st.count = 0;
        st.level = null;
        if (!st.incident && now - st.at > maxGap) states.delete(key);
      }
    for (let j = history.length - 1; j >= 0; j--)
      if (history[j].resolvedAt < now - retention) history.splice(j, 1);
    lastAt = now;
  }
  function snapshot() {
    const active = [...states.values()]
      .map((s) => s.incident)
      .filter(Boolean)
      .map((i) => ({ ...i }));
    return {
      sampledAt: lastAt,
      active: active.slice(0, 200),
      activeCount: active.length,
      history: history.map((i) => ({ ...i })),
    };
  }
  function exportState() {
    return {
      sequence,
      active: [...states.values()].map((s) => s.incident).filter(Boolean),
      history: history.slice(),
    };
  }
  function restore(saved) {
    if (!saved) return;
    sequence = saved.sequence || 0;
    for (const incident of saved.active || [])
      states.set(incident.key, { at: incident.lastSeenAt, count: 0, level: null, incident });
    history.push(
      ...(saved.history || [])
        .filter((x) => x.resolvedAt >= Date.now() - retention)
        .slice(0, maxHistory),
    );
  }
  function acknowledge(id, user, now = Date.now()) {
    const incident = [...states.values()].map((s) => s.incident).find((x) => x?.id === id);
    if (!incident) return false;
    if (!incident.acknowledgedAt) {
      incident.acknowledgedAt = now;
      incident.acknowledgedBy = String(user);
    }
    return true;
  }
  return { ingest, snapshot, exportState, restore, acknowledge };
}
function createMonitor(
  collect,
  {
    interval = 30000,
    engine = createEngine(),
    storeFactory = null,
    notifier = null,
    loadPolicy = null,
  } = {},
) {
  let timer = null,
    running = false,
    enabled = false,
    lastErrorAt = null,
    store = null,
    persistenceError = false,
    policy;
  function persist() {
    if (!storeFactory) return;
    try {
      if (!store) throw Error("storage unavailable");
      store.save(engine.exportState());
      persistenceError = false;
    } catch {
      persistenceError = true;
    }
  }
  async function tick() {
    if (running || !enabled) return;
    running = true;
    try {
      if (loadPolicy) {
        try {
          policy = await loadPolicy();
        } catch {
          /* Keep the last validated policy. */
        }
      }
      const rows = observations(await collect(), policy);
      const before = notifier ? structuredClone(engine.exportState()) : null;
      engine.ingest(rows);
      persist();
      if (notifier)
        notifier.publish(
          require("./alert-notifications").transitions(before, engine.exportState()),
        );
      lastErrorAt = null;
    } catch {
      lastErrorAt = Date.now();
    } finally {
      running = false;
      if (enabled) {
        timer = setTimeout(tick, interval);
        timer.unref?.();
      }
    }
  }
  return {
    start() {
      if (enabled) return;
      enabled = true;
      if (storeFactory && !store) {
        try {
          store = storeFactory();
          engine.restore(store.load());
        } catch {
          persistenceError = true;
        }
      }
      timer = setTimeout(tick, interval);
      timer.unref?.();
    },
    stop() {
      enabled = false;
      clearTimeout(timer);
    },
    acknowledge(id, user) {
      if (!enabled || !engine.acknowledge(id, user)) return false;
      persist();
      return true;
    },
    snapshot() {
      return {
        enabled,
        lastErrorAt,
        notifications: notifier?.snapshot(),
        persistence: storeFactory
          ? persistenceError
            ? "unavailable"
            : store
              ? "online"
              : "inactive"
          : "memory",
        ...engine.snapshot(),
      };
    },
  };
}
module.exports = { observations, createEngine, createMonitor };
