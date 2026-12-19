const { aggregate, pageMedia, quality } = require("./media");
const enabled = () => process.env.DIAGNOSTICS_SIMULATION === "true";
function simulate(query = {}) {
  const count = [50, 300, 500, 1000, 2000].includes(Number(query.count))
    ? Number(query.count)
    : 300;
  const conferences = query.conferences !== "false",
    problems = query.problems !== "false";
  const now = Date.now(),
    channels = [],
    rows = [],
    bridges = [];
  const trunks = ["sim-trunk-a", "sim-trunk-b"];
  for (let i = 0; i < count; i++) {
    const id = "sim-" + i,
      ep = i % 2 ? trunks[i % 4 === 1 ? 0 : 1] : "sim-ramal-" + (10000 + i);
    const name = "PJSIP/" + ep + "-" + i.toString(16).padStart(8, "0");
    channels.push({ id, name });
    const bad = problems && i % 17 === 0,
      missing = problems && i % 29 === 0;
    const warning = problems && i % 11 === 0,
      poor = problems && i % 13 === 0;
    const rtt = bad ? 350 + (i % 70) : poor ? 240 : warning ? 140 : 18 + (i % 45),
      raw = bad ? 20 : poor ? 10 : warning ? 5 : 0,
      ticks = bad ? 480 : poor ? 320 : warning ? 200 : 24;
    const sample = {
      at: now,
      rttMs: rtt,
      reports: [
        {
          ssrc: String(i + 1),
          fractionLostRaw: raw,
          jitterTimestampUnits: ticks,
          cumulativeLost: bad ? 35 : 0,
        },
      ],
    };
    rows.push({
      id,
      channel: name,
      linkedid: "sim-call-" + Math.floor(i / 2),
      rx: missing ? null : sample,
      tx: missing ? null : sample,
      syntheticMetrics: missing
        ? null
        : { codec: "PCMU", clockHz: 8000, lossPercent: (raw * 100) / 256, jitterMs: ticks / 8 },
    });
  }
  const confCount = conferences ? Math.min(4, Math.floor(count / 10)) : 0;
  for (let i = 0; i < confCount; i++)
    bridges.push({
      id: "sim-conf-" + i,
      name: "ConfBridge SIM " + (9000 + i),
      technology: "softmix",
      channels: channels.slice(i * 10, i * 10 + 10).map((c) => c.id),
    });
  const media = aggregate(rows, { channels, bridges }, trunks);
  const history = Array.from({ length: 60 }, (_, i) => ({
    at: now - (59 - i) * 15000,
    ami: 3 + (i % 4),
    ari: problems && i % 13 === 0 ? 30 : 8 + (i % 7),
    db: 2 + (i % 3),
  }));
  return { media: pageMedia(media, query), history, simulated: true };
}
module.exports = { enabled, simulate };
