const num = (v) =>
  v == null || String(v).trim() === "" || !Number.isFinite(Number(v)) || Number(v) < 0
    ? null
    : Number(v);
const ms = (v) => (v === null ? null : v * 1000);
const clocks = { alaw: 8000, ulaw: 8000, g729: 8000, g722: 8000, opus: 48000, gsm: 8000 };
function parseStatus(e) {
  const v = e.variable || {},
    raw = String(v["CHANNEL(rtcp,all,audio)"] || "");
  const stats = Object.fromEntries(
    raw
      .split(";")
      .filter((s) => s.includes("="))
      .map((s) => {
        const i = s.indexOf("=");
        return [s.slice(0, i), s.slice(i + 1)];
      }),
  );
  const native = String(v["CHANNEL(audionativeformat)"] || e.nativeformats || "")
    .replace(/^\(|\)$/g, "")
    .toLowerCase();
  const codec = /^[a-z0-9_]+$/.test(native) ? native : null;
  return {
    id: e.uniqueid,
    channel: e.channel,
    linkedid: e.linkedid || e.uniqueid,
    codec,
    state: e.channelstatedesc,
    hold: v["CHANNEL(rtp,hold,audio)"],
    direct: v["CHANNEL(rtp,direct,audio)"],
    ssrc: stats.ssrc,
    remote: stats.themssrc,
    rx: num(stats.rxcount),
    tx: num(stats.txcount),
    lp: num(stats.lp),
    rlp: num(stats.rlp),
    rxJitter: ms(num(stats.rxjitter)),
    txJitter: ms(num(stats.txjitter)),
    rtt: ms(num(stats.rtt)),
    rxmes: num(stats.rxmes),
    txmes: num(stats.txmes),
  };
}
function derive(r, p, now) {
  const same =
    p &&
    now - p.at >= 5000 &&
    now - p.at <= 45000 &&
    r.ssrc &&
    r.remote &&
    r.ssrc === p.ssrc &&
    r.remote === p.remote &&
    r.codec === p.codec;
  const delta = (k) => (same && r[k] != null && p[k] != null && r[k] >= p[k] ? r[k] - p[k] : null);
  const rx = delta("rx"),
    tx = delta("tx"),
    lp = delta("lp"),
    rlp = delta("rlp");
  const rxLoss = rx != null && lp != null && rx + lp > 0 ? (100 * lp) / (rx + lp) : null;
  const txLoss = tx > 0 && rlp != null && rlp <= tx ? (100 * rlp) / tx : null;
  const eligible =
    r.state === "Up" &&
    r.hold === "0" &&
    r.direct === "(null)" &&
    p?.state === "Up" &&
    p.hold === "0" &&
    p.direct === "(null)";
  const stall =
    eligible && rx !== null && tx !== null && (rx === 0 || tx === 0)
      ? rx === 0 && tx === 0
        ? "both"
        : rx === 0
          ? "rx"
          : "tx"
      : null;
  const stalls = stall
    ? { direction: stall, count: p?.stalls?.direction === stall ? p.stalls.count + 1 : 1 }
    : null;
  const max = (...a) => {
    const v = a.filter((x) => x != null);
    return v.length ? Math.max(...v) : null;
  };
  const rxJitter = r.rx > 0 ? r.rxJitter : null,
    txJitter = r.rtt > 0 && r.tx > 0 ? r.txJitter : null;
  return {
    codec: r.codec,
    clockHz: clocks[r.codec] ?? null,
    rttMs: r.rtt > 0 ? r.rtt : null,
    jitterMs: max(rxJitter, txJitter),
    lossPercent: max(rxLoss, txLoss),
    rxJitterMs: rxJitter,
    txJitterMs: txJitter,
    rxLossPercent: rxLoss,
    txLossPercent: txLoss,
    rxPackets: r.rx,
    txPackets: r.tx,
    rxLost: r.lp,
    txLost: r.rlp,
    rxDelta: rx,
    txDelta: tx,
    rxmes: r.rxmes,
    txmes: r.txmes,
    hold: r.hold === "1" ? true : r.hold === "0" ? false : null,
    directMedia: r.direct === "(null)" ? false : r.direct ? true : null,
    stalls,
    mediaWarning: stalls?.count >= 3 ? stall : null,
  };
}
module.exports = { parseStatus, derive };
