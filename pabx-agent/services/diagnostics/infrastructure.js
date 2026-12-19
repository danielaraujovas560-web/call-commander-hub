const fs = require("node:fs/promises"),
  os = require("node:os");
const { execFile } = require("node:child_process"),
  { promisify } = require("node:util");
const exec = promisify(execFile);
const read = (p) => fs.readFile(p, "utf8").catch(() => null);
const services = [
  "asterisk",
  "asterisk-core",
  "pabx-agent",
  "pabx-agent-dev",
  "pabx-virtual",
  "mariadb",
  "nginx",
];
const localAmi = () =>
  ["127.0.0.1", "localhost", "::1"].includes(process.env.AMI_HOST || "127.0.0.1");
function parseStat(s) {
  if (!s) return null;
  const end = s.lastIndexOf(")");
  if (end < 0) return null;
  const a = s
    .slice(end + 2)
    .trim()
    .split(/\s+/);
  const ticks = Number(a[11]) + Number(a[12]),
    start = Number(a[19]);
  return Number.isFinite(ticks) && Number.isFinite(start) ? { ticks, start } : null;
}
function parseMemory(s) {
  const m = Object.fromEntries(
    (s || "")
      .split("\n")
      .map((l) => l.match(/^(\w+):\s+(\d+) kB/))
      .filter(Boolean)
      .map((a) => [a[1], Number(a[2]) * 1024]),
  );
  return {
    available: m.MemAvailable ?? null,
    swapTotal: m.SwapTotal ?? null,
    swapFree: m.SwapFree ?? null,
  };
}
function parseNetwork(s) {
  return (s || "")
    .split("\n")
    .filter((l) => l.includes(":"))
    .map((l) => {
      const [name, v] = l.split(":");
      const a = v.trim().split(/\s+/).map(Number);
      return {
        name: name.trim(),
        rx: a[0],
        tx: a[8],
        rxErrors: a[2],
        txErrors: a[10],
        rxDrops: a[3],
        txDrops: a[11],
      };
    })
    .filter((r) => Object.values(r).slice(1).every(Number.isFinite));
}
function parseTasks(s) {
  const lines = Array.isArray(s) ? s.join("\n") : typeof s === "string" ? s : "";
  if (!/Processor\s+Processed\s+In Queue/.test(lines)) return null;
  return lines
    .split("\n")
    .map((l) => l.trim().match(/^(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)(?:\s+\d+){0,2}$/))
    .filter(Boolean)
    .map((a) => ({
      name: a[1],
      processed: +a[2],
      queued: +a[3],
      peak: +a[4],
      low: +a[5],
      high: +a[6],
    }));
}
let previous = new Map(),
  netPrevious = new Map(),
  previousTotal = null,
  previousAt = null,
  taskCache = null,
  taskAt = 0;
const history = [];
let clockTicks = null;
async function getClockTicks() {
  if (clockTicks !== null) return clockTicks;
  try {
    const { stdout } = await exec("getconf", ["CLK_TCK"], { timeout: 1000, maxBuffer: 1024 });
    const n = Number(stdout.trim());
    if (Number.isFinite(n) && n > 0) clockTicks = n;
  } catch {}
  return clockTicks;
}
function processUptime(start, hz, uptime) {
  return hz > 0 && Number.isFinite(start) && Number.isFinite(uptime) && uptime >= start / hz
    ? Math.floor(uptime - start / hz)
    : null;
}
async function processRow(service, total, delta, next, hz) {
  let pid = null;
  try {
    const { stdout } = await exec(
      "systemctl",
      ["show", service + ".service", "-p", "MainPID", "--value"],
      { timeout: 1500, maxBuffer: 4096 },
    );
    pid = Number(stdout.trim());
  } catch {}
  if (service === "asterisk" && !pid) {
    pid = Number(await read("/run/asterisk/asterisk.pid"));
    if (pid > 0 && (await read("/proc/" + pid + "/comm"))?.trim() !== "asterisk") pid = null;
  }
  if (!Number.isSafeInteger(pid) || pid <= 0) return { service, pid: null };
  const base = "/proc/" + pid;
  const [stat, status, limits, fds] = await Promise.all([
    read(base + "/stat"),
    read(base + "/status"),
    read(base + "/limits"),
    fs
      .readdir(base + "/fd")
      .then((a) => a.length)
      .catch(() => null),
  ]);
  const parsed = parseStat(stat);
  if (!parsed) return { service, pid: null };
  const old = previous.get(service);
  next.set(service, { ...parsed, pid });
  const cpu =
    old && old.pid === pid && old.start === parsed.start && delta > 0 && parsed.ticks >= old.ticks
      ? (100 * (parsed.ticks - old.ticks)) / delta
      : null;
  const rss = status?.match(/^VmRSS:\s+(\d+)/m),
    threads = status?.match(/^Threads:\s+(\d+)/m),
    limit = limits?.match(/^Max open files\s+(\d+)/m);
  return {
    service,
    pid,
    cpu,
    uptimeSeconds: processUptime(parsed.start, hz, os.uptime()),
    rss: rss ? +rss[1] * 1024 : null,
    threads: threads ? +threads[1] : null,
    fds,
    fdLimit: limit ? +limit[1] : null,
  };
}
async function tasks(amiCommand, now) {
  if (now - taskAt < 30000) return taskCache;
  taskAt = now;
  try {
    const r = await amiCommand("core show taskprocessors", 3000);
    const rows = parseTasks(r.output ?? r.Output);
    taskCache = rows
      ? {
          sampledAt: Date.now(),
          count: rows.length,
          queued: rows.reduce((a, r) => a + r.queued, 0),
          peak: rows.reduce((a, r) => Math.max(a, r.peak), 0),
          over: rows.filter((r) => r.high > 0 && r.queued >= r.high).length,
          rows: rows.sort((a, b) => b.queued - a.queued || b.peak - a.peak).slice(0, 5000),
        }
      : null;
  } catch {
    taskCache = null;
  }
  return taskCache;
}
async function collectInfrastructure(amiCommand) {
  const now = Date.now(),
    [mem, net, stat, hz] = await Promise.all([
      read("/proc/meminfo"),
      read("/proc/net/dev"),
      read("/proc/stat"),
      getClockTicks(),
    ]);
  const cpu = stat?.match(/^cpu\s+(.+)$/m);
  const total = cpu
    ? cpu[1]
        .trim()
        .split(/\s+/)
        .slice(0, 8)
        .map(Number)
        .reduce((a, b) => a + b, 0)
    : null;
  const delta = total !== null && previousTotal !== null ? total - previousTotal : null,
    next = new Map();
  const [processes, taskprocessors] = await Promise.all([
    Promise.all(services.map((s) => processRow(s, total, delta, next, hz))),
    tasks(amiCommand, now),
  ]);
  const network = parseNetwork(net).map((r) => {
    const old = netPrevious.get(r.name),
      seconds = (now - previousAt) / 1000;
    return {
      ...r,
      rxMbps: old && seconds > 0 && r.rx >= old.rx ? ((r.rx - old.rx) * 8) / seconds / 1e6 : null,
      txMbps: old && seconds > 0 && r.tx >= old.tx ? ((r.tx - old.tx) * 8) / seconds / 1e6 : null,
    };
  });
  previous = next;
  previousTotal = total;
  previousAt = now;
  netPrevious = new Map(network.map((r) => [r.name, r]));
  history.push({
    at: now,
    taskSampleAt: taskprocessors?.sampledAt ?? null,
    queued: taskprocessors?.queued ?? null,
    processes: processes.map((p) => ({
      service: p.service,
      cpu: p.cpu ?? null,
      rss: p.rss ?? null,
    })),
    network: network.map((n) => ({ name: n.name, rxMbps: n.rxMbps, txMbps: n.txMbps })),
  });
  while (history.length > 60 || history[0].at < now - 900000) history.shift();
  return {
    sampledAt: now,
    localAmi: localAmi(),
    memory: parseMemory(mem),
    load: os.loadavg(),
    processes,
    network,
    taskprocessors,
    history: history.slice(),
  };
}
module.exports = {
  collectInfrastructure,
  parseStat,
  parseMemory,
  parseNetwork,
  parseTasks,
  processUptime,
};
