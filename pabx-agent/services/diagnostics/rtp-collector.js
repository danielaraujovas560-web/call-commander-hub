const { onAmiEvent } = require("../../ami");
const { normalize, numeric } = require("./ami-collector");
const rows = new Map();
const TTL = 45000,
  LIMIT = 2000;
onAmiEvent((raw) => {
  const e = normalize(raw),
    id = e.uniqueid;
  if (!id) return;
  if (e.event === "Hangup") {
    rows.delete(id);
    return;
  }
  if (e.event !== "RTCPReceived" && e.event !== "RTCPSent") return;
  if (!String(e.channel || "").startsWith("PJSIP/")) return;
  const now = Date.now();
  const row = rows.get(id) || { id, channel: String(e.channel), rx: null, tx: null };
  row.linkedid = String(e.linkedid || row.linkedid || id);
  const reports = [];
  for (let i = 0; i < Math.min(numeric(e.reportcount) || 0, 32); i++) {
    reports.push({
      ssrc: String(e["report" + i + "sourcessrc"] || i),
      fractionLostRaw: numeric(e["report" + i + "fractionlost"]),
      jitterTimestampUnits: numeric(e["report" + i + "iajitter"]),
      cumulativeLost: numeric(e["report" + i + "cumulativelost"]),
    });
  }
  const rtt = numeric(e.rtt),
    direction = e.event === "RTCPReceived" ? "tx" : "rx";
  const old = row[direction];
  if (reports.length || rtt > 0)
    row[direction] = {
      at: now,
      rttMs: rtt > 0 ? rtt * 1000 : old?.rttAt > now - TTL ? old.rttMs : null,
      rttAt: rtt > 0 ? now : old?.rttAt || 0,
      reports: reports.length ? reports : old?.reportsAt > now - TTL ? old.reports : [],
      reportsAt: reports.length ? now : old?.reportsAt || 0,
    };
  rows.delete(id);
  rows.set(id, row);
  while (rows.size > LIMIT) rows.delete(rows.keys().next().value);
});
function snapshot() {
  const now = Date.now(),
    result = [];
  for (const [id, row] of rows) {
    const rx = row.rx && now - row.rx.at < TTL ? row.rx : null,
      tx = row.tx && now - row.tx.at < TTL ? row.tx : null;
    if (!rx && !tx) {
      rows.delete(id);
      continue;
    }
    const fresh = (s) =>
      s
        ? {
            ...s,
            rttMs: s.rttAt > now - TTL ? s.rttMs : null,
            reports: s.reportsAt > now - TTL ? s.reports : [],
          }
        : null;
    result.push({ ...row, rx: fresh(rx), tx: fresh(tx) });
  }
  return result;
}
module.exports = { snapshot };
