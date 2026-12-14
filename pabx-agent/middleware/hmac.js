const crypto = require("crypto");

const PABX_AGENT_SECRET = process.env.PABX_AGENT_SECRET;
// Seconds, including the boundary. Zero permits only the current second.
function signatureWindow(value) {
  if (value === undefined) return 30;
  if (/^(0|[1-9][0-9]{0,2})$/.test(value) && Number(value) <= 300) return Number(value);
  console.warn("[hmac] SIGNATURE_WINDOW inválida. Usando 30 segundos (intervalo permitido de 0 a 300).");
  return 30;
}
const SIGNATURE_WINDOW = signatureWindow(process.env.SIGNATURE_WINDOW);

const ROTAS_LIVRES = [
  "/auth/",
  "/tenant/",
  "/admin/",
  "/clientes",
  "/my/",
  "/audit-log/",
  "/gravacoes/",
  "/ramal-auth/",
  "/config/",
  "/api/internal/",
  "/api/mobile-push/",
  "/ramais-agenda",
  "/conferencias-agenda",
  "/conferencias-softphone/",
  "/ws/ramais/token",
];

function hmacMiddleware(req, res, next) {
  if (ROTAS_LIVRES.some((r) => req.path.startsWith(r))) return next();

  const ts = req.header("X-Timestamp");
  const sig = req.header("X-Signature");
  if (!ts || !sig) return res.status(401).json({ error: "Missing signature headers" });

  const now = Math.floor(Date.now() / 1000);
  if (typeof ts !== "string" || !/^[1-9][0-9]{9}$/.test(ts) ||
      Math.abs(now - Number(ts)) > SIGNATURE_WINDOW) {
    return res.status(401).json({ error: "Timestamp out of window" });
  }

  if (typeof sig !== "string" || !/^[0-9a-f]{64}$/.test(sig)) {
    return res.status(401).json({ error: "Invalid signature" });
  }

  // Some Express versions also expose {} when there was no body.
  // Keep the panel's JSON.stringify contract for explicitly sent {} and [].
  const body = req.hasJsonPayload || (req.body && Object.keys(req.body).length)
    ? JSON.stringify(req.body) : "";
  const bodyHash = crypto.createHash("sha256").update(body).digest("hex");
  const p = req.originalUrl;
  const expected = crypto
    .createHmac("sha256", PABX_AGENT_SECRET)
    .update(`${ts}.${req.method.toUpperCase()}.${p}.${bodyHash}`)
    .digest("hex");

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Invalid signature" });
  }
  next();
}

module.exports = hmacMiddleware;

module.exports.markJsonPayload = function markJsonPayload(req, _res, buffer) {
  req.hasJsonPayload = buffer.length > 0;
};
