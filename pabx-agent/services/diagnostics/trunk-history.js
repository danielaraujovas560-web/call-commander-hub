const WINDOW = 3600000;
function createTracker() {
  const store = new Map();
  return function track(data, channels, now = Date.now()) {
    if (data.status !== "online") return data;
    const active = new Map();
    if (channels)
      for (const c of channels) {
        const ep = String(c.channel || c.name || "")
          .replace(/^PJSIP\//, "")
          .replace(/-[0-9a-f]{8}$/i, "");
        const a = active.get(ep) || { count: 0, ids: new Set() };
        a.count++;
        if (c.linkedid) a.ids.add(c.linkedid);
        else a.incomplete = true;
        active.set(ep, a);
      }
    const names = new Set(data.rows.map((r) => r.endpoint));
    for (const k of store.keys()) if (!names.has(k)) store.delete(k);
    return {
      ...data,
      rows: data.rows.map((r) => {
        const h = store.get(r.endpoint) || { samples: [], loads: [] };
        store.set(r.endpoint, h);
        const at = Date.parse(data.sampledAt);
        const reachable = r.contacts.filter((c) => c.status === "Reachable");
        const values = reachable.map((c) => c.latencyMs).filter(Number.isFinite);
        const state =
          r.status !== "online"
            ? "unknown"
            : reachable.length
              ? "up"
              : r.contacts.length && r.contacts.every((c) => c.status === "Unreachable")
                ? "down"
                : "unknown";
        if (Number.isFinite(at) && h.samples.at(-1)?.at !== at)
          h.samples.push({ at, state, latencyMs: values.length ? Math.max(...values) : null });
        h.samples = h.samples.filter((s) => s.at >= now - WINDOW).slice(-60);
        const count = channels ? active.get(r.endpoint)?.count || 0 : null;
        const a = active.get(r.endpoint);
        const calls = channels && !a?.incomplete ? (a?.ids.size ?? 0) : null;
        if (count !== null) h.loads.push({ at: now, count, calls });
        h.loads = h.loads.filter((s) => s.at >= now - WINDOW).slice(-240);
        const known = h.samples.filter((s) => s.state !== "unknown"),
          lat = h.samples.map((s) => s.latencyMs).filter(Number.isFinite);
        const transitions = [];
        for (let i = 1; i < h.samples.length; i++) {
          const a = h.samples[i - 1],
            b = h.samples[i];
          if (
            b.at - a.at <= 90000 &&
            a.state !== "unknown" &&
            b.state !== "unknown" &&
            a.state !== b.state
          )
            transitions.push({ at: b.at, state: b.state });
        }
        return {
          ...r,
          monitor: {
            state,
            history: h.samples.slice(),
            availability: known.length
              ? (100 * known.filter((s) => s.state === "up").length) / known.length
              : null,
            knownSamples: known.length,
            unknownSamples: h.samples.length - known.length,
            min: lat.length ? Math.min(...lat) : null,
            max: lat.length ? Math.max(...lat) : null,
            average: lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length : null,
            activeChannels: count,
            activeCalls: calls,
            peakCalls: h.loads.some((s) => s.calls != null)
              ? Math.max(...h.loads.filter((s) => s.calls != null).map((s) => s.calls))
              : null,
            peakChannels: h.loads.length ? Math.max(...h.loads.map((s) => s.count)) : null,
            transitions,
            flapping: transitions.filter((t) => t.at >= now - 600000).length >= 3,
          },
        };
      }),
    };
  };
}
module.exports = { createTracker };
