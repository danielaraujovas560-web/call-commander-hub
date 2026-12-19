const test = require("node:test"),
  assert = require("node:assert/strict"),
  { createHmac } = require("node:crypto");
const { origin } = require("./audit-origin");
test("unsigned forwarded IP ignored", () => {
  assert.equal(
    origin(
      {
        socket: { remoteAddress: "127.0.0.1" },
        headers: { "x-forwarded-for": "8.8.8.8", "x-audit-ip": "8.8.8.8" },
      },
      "secret",
    ).sourceIp,
    "127.0.0.1",
  );
});
test("signed origin bound to method and route", () => {
  const ts = String(Math.floor(Date.now() / 1000)),
    method = "PUT",
    originalUrl = "/ramais/1",
    ip = "192.0.2.1",
    agent = "Browser";
  const sig = createHmac("sha256", "secret")
    .update(JSON.stringify([ts, method, originalUrl, ip, agent]))
    .digest("hex");
  const req = {
    method,
    originalUrl,
    socket: { remoteAddress: "127.0.0.1" },
    headers: {
      "x-audit-timestamp": ts,
      "x-audit-ip": ip,
      "x-audit-agent": agent,
      "x-audit-signature": sig,
    },
  };
  assert.equal(origin(req, "secret").sourceIp, ip);
  assert.equal(origin({ ...req, originalUrl: "/ramais/2" }, "secret").sourceIp, "127.0.0.1");
});

test("local nginx origin opt-in only for softphone and loopback bind", () => {
  const keys = ["PABX_AGENT_HOST", "AUDIT_AGENT_TRUST_LOCAL_PROXY"];
  const old = keys.map((k) => process.env[k]);
  try {
    process.env.PABX_AGENT_HOST = "127.0.0.1";
    process.env.AUDIT_AGENT_TRUST_LOCAL_PROXY = "true";
    const req = {
      originalUrl: "/ramal-auth/login",
      socket: { remoteAddress: "127.0.0.1" },
      headers: { "x-real-ip": "192.0.2.4" },
    };
    assert.equal(origin(req, "secret").sourceIp, "192.0.2.4");
    assert.equal(
      origin({ ...req, socket: { remoteAddress: "192.0.2.5" } }, "secret").sourceIp,
      "192.0.2.5",
    );
    assert.equal(origin({ ...req, originalUrl: "/auth/login" }, "secret").sourceIp, "127.0.0.1");
    process.env.PABX_AGENT_HOST = "::";
    assert.equal(origin(req, "secret").sourceIp, "127.0.0.1");
  } finally {
    keys.forEach((k, i) => {
      if (old[i] === undefined) delete process.env[k];
      else process.env[k] = old[i];
    });
  }
});
