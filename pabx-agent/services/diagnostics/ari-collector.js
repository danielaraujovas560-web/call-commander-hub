const { getDiagnosticsAri } = require("../../ari");
const { performance } = require("node:perf_hooks");
let pending = null;
async function collectAri() {
  const { client, websocketStatus } = getDiagnosticsAri();
  const unavailable = {
    status: "unavailable",
    websocketStatus,
    latencyMs: null,
    channels: null,
    bridges: null,
  };
  if (!client) return unavailable;
  if (!pending) {
    const start = performance.now();
    pending = Promise.all([client.channels.list(), client.bridges.list()])
      .then(([channels, bridges]) => ({
        status: "online",
        websocketStatus: getDiagnosticsAri().websocketStatus,
        latencyMs: Math.round((performance.now() - start) * 100) / 100,
        channels: channels.length,
        bridges: bridges.length,
        topology: {
          channels: channels.map((c) => ({ id: c.id, name: c.name })),
          bridges: bridges.map((b) => ({
            id: b.id,
            name: b.name,
            technology: b.technology,
            bridgeType: b.bridge_type,
            channels: b.channels || [],
          })),
        },
      }))
      .catch(() => unavailable)
      .finally(() => {
        pending = null;
      });
  }
  let timer;
  return Promise.race([
    pending,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(unavailable), 4000);
    }),
  ]).finally(() => clearTimeout(timer));
}
module.exports = { collectAri };
