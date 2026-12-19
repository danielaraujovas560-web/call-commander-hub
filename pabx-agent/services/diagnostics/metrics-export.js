const { csvCell } = require("../audit-export");

const MAX_SAMPLES = 240;
const RETENTION_MS = 60 * 60 * 1000;
const columns = [
  { key: "cpu", group: "host", label: "CPU (%)", value: (s) => s.system.cpuPercent },
  {
    key: "ram",
    group: "host",
    label: "RAM em uso (%)",
    value: (s) =>
      usage(
        s.infrastructure?.memory?.available ?? s.system.memoryFreeBytes,
        s.system.memoryTotalBytes,
      ),
  },
  {
    key: "disk",
    group: "host",
    label: "Disco em uso (%)",
    value: (s) => usage(s.system.disk?.availableBytes, s.system.disk?.totalBytes),
  },
  { key: "ami", group: "telephony", label: "Latência AMI (ms)", value: (s) => s.amiLatencyMs },
  { key: "ari", group: "telephony", label: "Latência ARI (ms)", value: (s) => s.ari.latencyMs },
  {
    key: "calls",
    group: "telephony",
    label: "Chamadas ativas",
    value: (s) => s.asterisk.activeCalls,
  },
  {
    key: "rtpLoss",
    group: "telephony",
    label: "Perda RTP máxima (%)",
    value: (s) => maximum(s.media?.sessions, "lossPercent"),
  },
  {
    key: "rtpJitter",
    group: "telephony",
    label: "Jitter RTP máximo (ms)",
    value: (s) => maximum(s.media?.sessions, "jitterMs"),
  },
  {
    key: "dbLatency",
    group: "database",
    label: "Latência MariaDB (ms)",
    value: (s) => s.database.latencyMs,
  },
  {
    key: "dbConnected",
    group: "database",
    label: "Conexões MariaDB",
    value: (s) => s.databaseDetails?.status?.Threads_connected,
  },
  {
    key: "dbQps",
    group: "database",
    label: "Consultas MariaDB por segundo",
    value: (s) => s.databaseDetails?.qps,
  },
];

function usage(available, total) {
  if (
    !Number.isFinite(available) ||
    !Number.isFinite(total) ||
    total <= 0 ||
    available < 0 ||
    available > total
  )
    return null;
  return Math.round(10000 * (1 - available / total)) / 100;
}

function maximum(rows, field) {
  let result = null;
  for (const row of rows ?? []) {
    const value = row[field];
    if (Number.isFinite(value) && value >= 0 && (result === null || value > result)) result = value;
  }
  return result;
}

function createMetricHistory() {
  const samples = [];

  function record(snapshot) {
    const at = Date.parse(snapshot.sampledAt);
    if (!Number.isFinite(at) || (samples.length && at <= samples.at(-1).at)) return;
    const values = Object.fromEntries(
      columns.map((column) => {
        const value = column.value(snapshot);
        return [column.key, Number.isFinite(value) && value >= 0 ? value : null];
      }),
    );
    samples.push({ at, values });
    while (samples.length > MAX_SAMPLES || samples[0].at < at - RETENTION_MS) samples.shift();
  }

  function select({ group, minutes }, now = Date.now()) {
    const selected = columns.filter((column) => group === "all" || column.group === group);
    return {
      headings: ["Coleta (UTC)", ...selected.map((column) => column.label)],
      rows: samples
        .filter((sample) => sample.at >= now - minutes * 60000 && sample.at <= now)
        .map((sample) => [
          new Date(sample.at).toISOString(),
          ...selected.map((column) => sample.values[column.key]),
        ]),
    };
  }

  return { record, select };
}

function parseFilters({ format, group, minutes }) {
  if (
    !["csv", "xlsx"].includes(format) ||
    !["all", "host", "telephony", "database"].includes(group) ||
    !["5", "10", "15", "30", "60"].includes(minutes)
  )
    throw Object.assign(Error("Escolha um formato, grupo e período válidos."), { status: 400 });
  return { format, group, minutes: Number(minutes) };
}

async function buildFile({ headings, rows }, format, now = Date.now()) {
  let buffer;
  if (format === "csv") {
    const lines = [headings, ...rows].map((row) =>
      row
        .map((value) =>
          typeof value === "number" ? csvCell(String(value).replace(".", ",")) : csvCell(value),
        )
        .join(";"),
    );
    buffer = Buffer.from("\uFEFF" + lines.join("\r\n"), "utf8");
  } else {
    const ExcelJS = require("exceljs");
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Métricas");
    sheet.columns = headings.map((header) => ({ header, width: Math.max(25, header.length + 2) }));
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.getRow(1).font = { bold: true };
    sheet.addRows(rows);
    buffer = Buffer.from(await book.xlsx.writeBuffer());
  }
  return {
    filename:
      "diagnostico-metricas-" + new Date(now).toISOString().replace(/[:.]/g, "-") + "." + format,
    content: buffer.toString("base64"),
    count: rows.length,
  };
}

module.exports = { createMetricHistory, parseFilters, buildFile };
