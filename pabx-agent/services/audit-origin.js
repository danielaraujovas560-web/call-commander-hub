const { isIP } = require("node:net");
const { createHmac, timingSafeEqual } = require("node:crypto");
const ip = (v) => (typeof v === "string" && isIP(v.trim()) ? v.trim() : null);
const ua = (v) => (typeof v === "string" ? v.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 512) : null);
function origin(req, secret = process.env.PABX_AGENT_SECRET) {
  const peer = ip(req.socket?.remoteAddress);
  const h = req.headers || {},
    ts = h["x-audit-timestamp"],
    client = ip(h["x-audit-ip"]),
    agent = ua(h["x-audit-agent"]),
    sig = h["x-audit-signature"];
  if (
    secret &&
    typeof ts === "string" &&
    /^\d{10}$/.test(ts) &&
    Math.abs(Date.now() / 1000 - Number(ts)) <= 30 &&
    typeof sig === "string" &&
    /^[0-9a-f]{64}$/.test(sig)
  ) {
    const expected = createHmac("sha256", secret)
      .update(JSON.stringify([ts, req.method, req.originalUrl, client || "", agent || ""]))
      .digest("hex");
    if (timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex")))
      return {
        sourceIp: client,
        sourceKind: client ? "panel_proxy" : "panel_unknown",
        userAgent: agent,
      };
  }
  // Direct softphone traffic reaches the agent through local nginx. Only trust
  // the overwritten header when the agent is explicitly configured for local ingress.
  const local = peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1";
  const loopbackBind =
    process.env.PABX_AGENT_HOST === "127.0.0.1" ||
    (!process.env.PABX_AGENT_HOST && process.env.DIAGNOSTICS_SIMULATION === "true");
  if (
    local &&
    loopbackBind &&
    process.env.AUDIT_AGENT_TRUST_LOCAL_PROXY === "true" &&
    /^\/ramal-auth\//.test(req.originalUrl || "")
  ) {
    const forwarded = ip(h["x-real-ip"]);
    if (forwarded)
      return { sourceIp: forwarded, sourceKind: "local_proxy", userAgent: ua(h["user-agent"]) };
  }
  return {
    sourceIp: peer,
    sourceKind: peer ? "socket" : "unknown",
    userAgent: ua(h["user-agent"]),
  };
}
function cleanOrigin(e) {
  return {
    sourceIp: ip(e.sourceIp),
    sourceKind: ["panel_proxy", "panel_unknown", "local_proxy", "socket", "unknown"].includes(
      e.sourceKind,
    )
      ? e.sourceKind
      : null,
    userAgent: ua(e.userAgent),
  };
}
module.exports = { origin, cleanOrigin };
