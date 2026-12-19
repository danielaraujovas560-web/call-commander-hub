// Pure aggregation: no AMI calls, no database writes.
const labels = ["unknown", "excellent", "good", "warning", "poor", "critical"];
const rank = (q) => labels.indexOf(q);
const max = (values) => {
  const v = values.filter((x) => typeof x === "number" && Number.isFinite(x));
  return v.length ? Math.max(...v) : null;
};
function quality(rtt, loss, jitter) {
  const grades = [];
  for (const [v, limits] of [
    [rtt, [50, 100, 200, 300]],
    [loss, [0.5, 1, 3, 5]],
    [jitter, [10, 20, 30, 50]],
  ]) {
    if (v == null) continue;
    const i = limits.findIndex((t) => v <= t);
    grades.push(i < 0 ? 5 : i + 1);
  }
  return labels[grades.length ? Math.max(...grades) : 0];
}
// RTCP fraction is an unsigned 8-bit fixed-point value (RFC 3550).
function fractionPercent(v) {
  return Number.isInteger(v) && v >= 0 && v <= 255 ? (v * 100) / 256 : null;
}
const endpoint = (name) =>
  String(name || "")
    .replace(/^PJSIP[/]/, "")
    .replace(/-[0-9a-f]{8}$/i, "");
function aggregate(rows, topology, trunks) {
  const live = topology
    ? new Map(
        topology.channels.filter((c) => String(c.name).startsWith("PJSIP/")).map((c) => [c.id, c]),
      )
    : null;
  const all = new Map(rows.filter((r) => !live || live.has(r.id)).map((r) => [r.id, r]));
  if (live)
    for (const [id, c] of live)
      if (!all.has(id)) all.set(id, { id, linkedid: id, channel: c.name, rx: null, tx: null });
  const membership = new Map();
  for (const b of topology?.bridges || []) for (const id of b.channels) membership.set(id, b);
  const groups = new Map(),
    counts = Object.fromEntries(labels.map((q) => [q, 0])),
    trunkSet = new Set(trunks);
  let sum = 0,
    n = 0,
    partial = 0;
  for (const r of all.values()) {
    const b = membership.get(r.id);
    const conference = b?.technology === "softmix" && String(b.name || "").startsWith("ConfBridge");
    const key = b ? "bridge:" + b.id : "linked:" + (r.linkedid || r.id);
    const g = groups.get(key) || {
      id: key,
      type: conference ? "conference" : b ? "bridge" : "call",
      name: b?.name || "",
      channels: [],
      quality: "unknown",
      rttMs: null,
      lossPercent: null,
      jitterMs: null,
    };
    const metrics = r.metrics ?? r.syntheticMetrics;
    const rtt = metrics?.rttMs ?? (r.tx?.rttMs > 0 ? r.tx.rttMs : null);
    // Asterisk event encoding must be confirmed on the deployed build before conversion.
    const loss = metrics?.lossPercent ?? null,
      jitter = metrics?.jitterMs ?? null;
    const q = quality(rtt, loss, jitter);
    const ep = endpoint(r.channel);
    const channel = {
      ...r,
      endpoint: ep,
      kind: trunkSet.has(ep) ? "trunk" : "extension",
      rttMs: rtt,
      lossPercent: loss,
      jitterMs: jitter,
      codec: metrics?.codec ?? null,
      clockHz: metrics?.clockHz ?? null,
      quality: q,
    };
    g.channels.push(channel);
    g.rttMs = max([g.rttMs, rtt]);
    g.lossPercent = max([g.lossPercent, loss]);
    g.jitterMs = max([g.jitterMs, jitter]);
    if (rank(q) > rank(g.quality)) g.quality = q;
    counts[q]++;
    if (rtt !== null) {
      sum += rtt;
      n++;
    }
    if (rtt === null || loss === null || jitter === null) partial++;
    groups.set(key, g);
  }
  const sessions = [...groups.values()]
    .map((g) => ({
      ...g,
      name:
        g.name ||
        g.channels
          .slice(0, 2)
          .map((c) => c.endpoint)
          .join(" ↔ "),
      partial: g.channels.filter(
        (c) => c.rttMs == null || c.lossPercent == null || c.jitterMs == null,
      ).length,
      missing: g.channels.filter((c) => c.quality === "unknown").length,
    }))
    .sort(
      (a, b) =>
        rank(b.quality) - rank(a.quality) ||
        (b.rttMs ?? -1) - (a.rttMs ?? -1) ||
        (b.lossPercent ?? -1) - (a.lossPercent ?? -1) ||
        b.missing - a.missing ||
        a.id.localeCompare(b.id),
    );
  return {
    sessions,
    summary: {
      channels: all.size,
      counts,
      partial,
      averageRtt: n ? sum / n : null,
      conferences: sessions.filter((s) => s.type === "conference").length,
      sessions: sessions.length,
      topologyAvailable: !!topology,
    },
  };
}
function pageMedia(media, query = {}) {
  const search = String(query.search || "")
    .slice(0, 120)
    .toLowerCase();
  const type = String(query.type || "all"),
    q = String(query.quality || "all");
  const filtered = media.sessions.filter(
    (s) =>
      (type === "all" || type === s.type || s.channels.some((c) => c.kind === type)) &&
      (q === "all" || s.channels.some((c) => c.quality === q)) &&
      (!search ||
        s.name.toLowerCase().includes(search) ||
        s.channels.some((c) => c.endpoint.toLowerCase().includes(search))),
  );
  const size = 20,
    page = Math.min(
      Math.max(1, Math.floor(Number(query.page) || 1)),
      Math.max(1, Math.ceil(filtered.length / size)),
    );
  return {
    summary: media.summary,
    total: filtered.length,
    page,
    pageSize: size,
    sessions: filtered
      .slice((page - 1) * size, page * size)
      .map((s) => ({ ...s, channelCount: s.channels.length, channels: s.channels.slice(0, 100) })),
  };
}
module.exports = { aggregate, pageMedia, quality, fractionPercent };
