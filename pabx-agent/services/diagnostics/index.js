const os = require("node:os");
const fs = require("node:fs/promises");
const { performance } = require("node:perf_hooks");
const pool = require("../../config/db");
const { amiAction, amiCommand } = require("../../ami");

const { ping } = require("./ami-collector");
const { trunks } = require("./trunk-collector");
const { collectAri } = require("./ari-collector");
const rtp = require("./rtp-collector");
const { collectStatus } = require("./media-status");
const { aggregate, pageMedia } = require("./media");
const trackTrunks = require("./trunk-history").createTracker();
const { collectInfrastructure } = require("./infrastructure");
const collectDatabase = require("./database").createCollector(pool, amiCommand);
const TTL = 15000;
const history = [];
const metricHistory = require("./metrics-export").createMetricHistory();
let cached = null;
let pending = null;
let dbPending = null;

function cpuTotals() {
  return os.cpus().reduce(
    (acc, cpu) => {
      acc.idle += cpu.times.idle;
      acc.total += Object.values(cpu.times).reduce((a, b) => a + b, 0);
      return acc;
    },
    { idle: 0, total: 0 },
  );
}
let previousCpu = cpuTotals();

function numberOrNull(value) {
  if (value == null || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

async function database() {
  if (!dbPending) {
    const start = performance.now();
    dbPending = pool
      .query({ sql: "SELECT 1", timeout: 3000 })
      .then(() => ({ status: "online", latencyMs: Math.round(performance.now() - start) }))
      .catch(() => ({ status: "unavailable", latencyMs: null }))
      .finally(() => {
        dbPending = null;
      });
  }
  let timer;
  try {
    return await Promise.race([
      dbPending,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ status: "unavailable", latencyMs: null }), 3500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function asterisk() {
  try {
    const response = await amiAction({ action: "CoreStatus" }, 4000);
    const fields = Object.fromEntries(
      Object.entries(response || {}).map(([k, v]) => [k.toLowerCase(), v]),
    );
    if (String(fields.response).toLowerCase() !== "success") throw new Error("AMI rejected");
    return {
      status: "online",
      activeCalls: numberOrNull(fields.corecurrentcalls),
      startupDate: fields.corestartupdate || null,
      startupTime: fields.corestartuptime || null,
    };
  } catch {
    return { status: "unavailable", activeCalls: null, startupDate: null, startupTime: null };
  }
}

async function collect() {
  const now = cpuTotals();
  const delta = now.total - previousCpu.total;
  const cpuPercent =
    delta > 0
      ? Math.max(0, Math.min(100, Math.round(100 * (1 - (now.idle - previousCpu.idle) / delta))))
      : null;
  previousCpu = now;
  const total = os.totalmem();
  const free = os.freemem();
  const [db, pbx, disk, amiLatencyMs, ari, trunkData, statusRows, infrastructure, databaseDetails] =
    await Promise.all([
      database(),
      asterisk(),
      fs
        .statfs("/")
        .then((s) => ({ totalBytes: s.blocks * s.bsize, availableBytes: s.bavail * s.bsize }))
        .catch(() => null),
      ping(),
      collectAri(),
      trunks(),
      collectStatus(),
      collectInfrastructure(amiCommand).catch(() => null),
      collectDatabase().catch(() => null),
    ]);
  const { topology, ...ariPublic } = ari;
  const passive = new Map(rtp.snapshot().map((r) => [r.id, r]));
  const rows =
    statusRows === null
      ? [...passive.values()]
      : statusRows.map((r) => ({
          ...passive.get(r.id),
          ...r,
          rx: passive.get(r.id)?.rx ?? null,
          tx: passive.get(r.id)?.tx ?? null,
        }));
  const media = aggregate(
    rows,
    topology,
    trunkData.rows.map((t) => t.endpoint),
  );
  return {
    sampledAt: new Date().toISOString(),
    agent: { status: "online", uptimeSeconds: Math.floor(process.uptime()) },
    system: {
      hostname: os.hostname(),
      cpuPercent,
      logicalCpus: os.cpus().length,
      memoryTotalBytes: total,
      memoryFreeBytes: free,
      uptimeSeconds: Math.floor(os.uptime()),
      disk,
    },
    infrastructure,
    databaseDetails,
    database: db,
    asterisk: pbx,
    amiLatencyMs,
    ari: ariPublic,
    trunks: trackTrunks(
      trunkData,
      statusRows ?? topology?.channels.filter((c) => String(c.name).startsWith("PJSIP/")) ?? null,
    ),
    media,
  };
}

async function getSnapshot() {
  if (cached && Date.now() - cached.at < TTL) return cached.value;
  if (!pending)
    pending = collect()
      .then((value) => {
        const at = Date.now();
        history.push({
          at,
          ami: value.amiLatencyMs,
          ari: value.ari.latencyMs,
          db: value.database.latencyMs,
        });
        while (history.length > 60 || history[0].at < at - 900000) history.shift();
        value.history = history.slice();
        metricHistory.record(value);
        cached = { at, value };
        return value;
      })
      .finally(() => {
        pending = null;
      });
  return pending;
}

async function getPage(query) {
  const { media, ...snapshot } = await getSnapshot();
  return { ...snapshot, alerts: alertMonitor.snapshot(), media: pageMedia(media, query) };
}
const notificationService = require("./notification-service").createService({
  onMonitorChange: (enabled) => {
    if (enabled) alertMonitor.start();
    else alertMonitor.stop();
  },
});
const alertPolicy = require("./alert-policy").createPolicyRepository(pool);
const alertMonitor = require("./alerts").createMonitor(getSnapshot, {
  loadPolicy: alertPolicy.load,
  notifier: {
    publish: (events) => notificationService.enqueue(events),
    snapshot: () => notificationService.snapshot(),
  },
  storeFactory: () => {
    const { openStore, defaultPath } = require("./alert-store");
    return openStore(defaultPath());
  },
});
module.exports = {
  getSnapshot,
  getPage,
  alertMonitor,
  notificationService,
  alertPolicy,
  metricHistory,
};
