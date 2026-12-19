const { amiAction, onAmiEvent, nextActionId } = require("../../ami");
const { parseStatus, derive } = require("./media-metrics");
const { snapshot: passiveSnapshot } = require("./rtp-collector");

const CODEC = "CHANNEL(audionativeformat)";
const MEDIA = [
  CODEC,
  "CHANNEL(rtcp,all,audio)",
  "CHANNEL(rtp,hold,audio)",
  "CHANNEL(rtp,direct,audio)",
].join(",");
const MEDIA_BATCH = 24;
const MEDIA_WORKERS = 4;
const MEDIA_BUDGET_MS = 3000;
let previous = new Map();
let offset = 0;

function readStatus({ channel, timeout = 5000 } = {}) {
  const id = nextActionId();
  return new Promise((resolve, reject) => {
    const rows = [];
    let done = false;
    const finish = (error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unsubscribe();
      if (error) reject(error);
      else resolve(rows);
    };
    const unsubscribe = onAmiEvent((raw) => {
      const event = Object.fromEntries(
        Object.entries(raw || {}).map(([key, value]) => [key.toLowerCase(), value]),
      );
      if (event.actionid !== id) return;
      if (event.event === "StatusComplete") return finish();
      if (event.event !== "Status" || !String(event.channel).startsWith("PJSIP/")) return;
      if (rows.length >= 5000) return finish(Error("Status limit"));
      rows.push(parseStatus(event));
    });
    const timer = setTimeout(() => finish(Error("Status timeout")), timeout);
    const request = { action: "Status", actionid: id, variables: CODEC };
    if (channel) Object.assign(request, { channel, variables: MEDIA });
    Promise.resolve()
      .then(() => amiAction(request, timeout))
      .then((response) => {
        if (String(response.response).toLowerCase() !== "success") finish(Error("Status rejected"));
      })
      .catch(finish);
  });
}

async function enrich(rows) {
  const withMedia = new Set(passiveSnapshot().map((row) => row.id));
  const eligible = rows.filter((row) => row.id && (row.state === "Up" || withMedia.has(row.id)));
  const selected = [];
  for (let i = 0; i < Math.min(eligible.length, MEDIA_BATCH); i++)
    selected.push(eligible[(offset + i) % eligible.length]);
  offset = eligible.length ? (offset + selected.length) % eligible.length : 0;

  const deadline = Date.now() + MEDIA_BUDGET_MS;
  const details = new Map();
  let cursor = 0;
  async function worker() {
    while (cursor < selected.length) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return;
      const row = selected[cursor++];
      try {
        const candidates = await readStatus({
          channel: row.channel,
          timeout: Math.min(800, remaining),
        });
        const detail = candidates.find(
          (item) => item.id === row.id && item.channel === row.channel,
        );
        if (detail) details.set(row.id, detail);
      } catch {
        // Channels may hang up between inventory and media sampling.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(MEDIA_WORKERS, selected.length) }, worker));
  return rows.map((row) => details.get(row.id) ?? row);
}

async function collectStatus() {
  try {
    const rows = await enrich(await readStatus());
    const now = Date.now();
    const next = new Map();
    const result = rows.map((row) => {
      const metrics = derive(row, previous.get(row.id), now);
      next.set(row.id, { ...row, at: now, stalls: metrics.stalls });
      return { id: row.id, channel: row.channel, linkedid: row.linkedid, metrics };
    });
    previous = next;
    return result;
  } catch {
    previous.clear();
    return null;
  }
}

module.exports = { collectStatus };
