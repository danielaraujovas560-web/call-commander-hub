const pool = require("../../config/db");
const { endpointContacts } = require("./ami-collector");
const { registrations } = require("./registration-collector");
let pending = null,
  cached = null;
async function collect() {
  const [rows] = await pool.query({
    sql: "SELECT DISTINCT tronco_pjsip FROM troncos WHERE tronco_pjsip IS NOT NULL LIMIT 1000",
    timeout: 3000,
  });
  const registrationPromise = registrations();
  const result = [];
  for (let i = 0; i < rows.length; i += 4) {
    result.push(
      ...(await Promise.all(
        rows.slice(i, i + 4).map(async (r) => {
          const endpoint = String(r.tronco_pjsip).trim();
          try {
            return { endpoint, status: "online", contacts: await endpointContacts(endpoint) };
          } catch {
            return { endpoint, status: "unavailable", contacts: [] };
          }
        }),
      )),
    );
  }
  const registration = await registrationPromise;
  return { status: "online", registration, rows: result, sampledAt: new Date().toISOString() };
}
function trunks() {
  if (cached && Date.now() - cached.at < 60000) return Promise.resolve(cached.value);
  if (!pending)
    pending = collect()
      .catch(() => ({ status: "unavailable", rows: [] }))
      .then((value) => {
        cached = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        pending = null;
      });
  let timer;
  return Promise.race([
    pending,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve({ status: "unavailable", rows: [] }), 4500);
    }),
  ]).finally(() => clearTimeout(timer));
}
module.exports = { trunks };
