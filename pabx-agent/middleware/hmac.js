const crypto = require("crypto");

const PABX_AGENT_SECRET = process.env.PABX_AGENT_SECRET;
// Seconds, including the boundary. Zero permits only the current second.
function signatureWindow(value) {
  if (value === undefined) return 30;
  if (/^(0|[1-9][0-9]{0,2})$/.test(value) && Number(value) <= 300) return Number(value);
  console.warn(
    "[hmac] SIGNATURE_WINDOW inválida. Usando 30 segundos (intervalo permitido de 0 a 300).",
  );
  return 30;
}
const SIGNATURE_WINDOW = signatureWindow(process.env.SIGNATURE_WINDOW);

const { softphoneRoute } = require("../services/access");
const { state } = require("../services/session-state");

function hmacMiddleware(req, res, next) {
  const path = req.path.replace(/\/$/, "");
  if (path.startsWith("/api/internal/")) return next(); // separate internalOnly guard
  const ts = req.header("X-Timestamp");
  const sig = req.header("X-Signature-V2");
  const nonce = req.header("X-Request-Nonce");
  if (
    !sig &&
    !nonce &&
    !ts &&
    !req.header("X-Signature") &&
    (softphoneRoute(req.method, path) ||
      (req.method === "POST" && /^\/ramal-auth\/(login|refresh|logout)$/.test(path)) ||
      (req.method === "GET" && path === "/config/sip"))
  ) {
    delete req.headers["x-audit-signature"];
    req.directSoftphone = true;
    return next();
  }
  if (typeof nonce !== "string" || !/^[a-f0-9]{48}$/.test(nonce))
    return res.status(401).json({ error: "Invalid request identifier" });
  if (!ts || !sig) return res.status(401).json({ error: "Missing signature headers" });

  const now = Math.floor(Date.now() / 1000);
  if (
    typeof ts !== "string" ||
    !/^[1-9][0-9]{9}$/.test(ts) ||
    Math.abs(now - Number(ts)) > SIGNATURE_WINDOW
  ) {
    return res.status(401).json({ error: "Timestamp out of window" });
  }

  if (typeof sig !== "string" || !/^[0-9a-f]{64}$/.test(sig)) {
    return res.status(401).json({ error: "Invalid signature" });
  }

  // Some Express versions also expose {} when there was no body.
  // Keep the panel's JSON.stringify contract for explicitly sent {} and [].
  const body =
    req.hasJsonPayload || (req.body && Object.keys(req.body).length)
      ? JSON.stringify(req.body)
      : "";
  const bodyHash = crypto.createHash("sha256").update(body).digest("hex");
  const authorization = crypto
    .createHash("sha256")
    .update(req.header("Authorization") || "")
    .digest("hex");
  const payload = JSON.stringify([
    "pabx-v2",
    ts,
    nonce,
    req.method.toUpperCase(),
    req.originalUrl,
    bodyHash,
    req.header("X-Tenant-Id") || "",
    authorization,
    req.header("X-Audit-Signature") || "",
  ]);
  const expected = crypto.createHmac("sha256", PABX_AGENT_SECRET).update(payload).digest("hex");

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Invalid signature" });
  }
  try {
    if (!state().consume("request:" + nonce, Number(ts) + SIGNATURE_WINDOW))
      return res.status(401).json({ error: "Requisição expirada ou já utilizada." });
  } catch {
    return res.status(503).json({ error: "Validação da requisição indisponível." });
  }
  return next();
}

module.exports = hmacMiddleware;

module.exports.markJsonPayload = function markJsonPayload(req, _res, buffer) {
  req.hasJsonPayload = buffer.length > 0;
};
