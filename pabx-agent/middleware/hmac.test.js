const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const { compileFunction } = require("node:vm");
const { Readable } = require("node:stream");

const secret = crypto.randomBytes(32).toString("hex");
const now = 1800000000;
const source = fs.readFileSync(require.resolve("./hmac"), "utf8");
function middleware(window) {
  const mod = {};
  const env = { PABX_AGENT_SECRET: secret, SIGNATURE_WINDOW: window };
  const warnings = [];
  const used = new Set();
  const fakeState = {
    consume(key) {
      if (used.has(key)) return false;
      used.add(key);
      return true;
    },
  };
  const load = (id) =>
    id === "../services/session-state" ? { state: () => fakeState } : require(id);
  compileFunction(source, ["module", "require", "process", "Date", "console"])(
    mod,
    load,
    { env },
    { now: () => now * 1000 },
    { warn: (line) => warnings.push(line) },
  );
  return { verify: mod.exports, warnings };
}

function check(
  verify,
  {
    ts = String(now),
    body = "",
    req = {},
    override = {},
    nonce = crypto.randomBytes(24).toString("hex"),
  } = {},
) {
  const method = "POST",
    originalUrl = "/fixture?item=1";
  const hash = crypto.createHash("sha256").update(body).digest("hex");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(
      JSON.stringify([
        "pabx-v2",
        ts,
        nonce,
        method,
        originalUrl,
        hash,
        "",
        crypto.createHash("sha256").update("").digest("hex"),
        "",
      ]),
    )
    .digest("hex");
  const headers = {
    "X-Timestamp": ts,
    "X-Signature-V2": signature,
    "X-Request-Nonce": nonce,
    ...override,
  };
  const response = {
    status(code) {
      this.code = code;
      return this;
    },
    json() {},
  };
  let calls = 0;
  verify(
    Object.assign(req, { path: "/fixture", method, originalUrl, header: (key) => headers[key] }),
    response,
    () => {
      calls++;
    },
  );
  assert.equal(calls, response.code ? 0 : 1);
  return response.code || 200;
}

test("HMAC accepts inclusive clock skew in seconds and rejects stale or future requests", () => {
  for (const [setting, seconds] of [
    [undefined, 30],
    ["0", 0],
    ["300", 300],
    ["15", 15],
  ]) {
    const { verify, warnings } = middleware(setting);
    assert.equal(warnings.length, 0);
    for (const direction of [-1, 1]) {
      assert.equal(check(verify, { ts: String(now + direction * seconds) }), 200);
      assert.equal(check(verify, { ts: String(now + direction * (seconds + 1)) }), 401);
    }
  }
});

test("HMAC rejects noncanonical timestamp and signature headers", () => {
  const { verify } = middleware();
  for (const ts of [
    "",
    "invalid",
    String(now * 1000),
    now + ".0",
    " " + now,
    "0" + now,
    [String(now)],
  ])
    assert.equal(check(verify, { ts }), 401);
  for (const sig of ["", "a", "A".repeat(64), "0".repeat(64), ["abc"]])
    assert.equal(check(verify, { override: { "X-Signature-V2": sig } }), 401);
});

test("Invalid clock settings warn without logging the input and restore 30 seconds", () => {
  for (const setting of ["", "invalid", "-1", "30.5", "301", "Infinity"]) {
    const { verify, warnings } = middleware(setting);
    assert.equal(warnings.length, 1);
    assert.equal(check(verify, { ts: String(now - 30) }), 200);
    assert.equal(check(verify, { ts: String(now - 31) }), 401);
  }
});

test("Explicit empty collections and absent JSON have distinct signatures", () => {
  const { verify } = middleware();
  assert.equal(check(verify, { req: { body: {} } }), 200);
  for (const body of ["{}", "[]", '{"item":1}']) {
    const req = { body: JSON.parse(body), hasJsonPayload: true };
    assert.equal(check(verify, { body, req }), 200);
    assert.equal(check(verify, { req }), 401);
  }
});

test("Express JSON parser preserves payload presence for the HMAC middleware", async (t) => {
  let express;
  try {
    express = require("express");
  } catch (error) {
    if (
      error.code === "MODULE_NOT_FOUND" &&
      error.message.startsWith("Cannot find module 'express'")
    )
      return t.skip("Install agent dependencies for Express integration");
    throw error;
  }
  const { verify } = middleware();
  const parse = express.json({ verify: verify.markJsonPayload });
  for (const body of ["", "{}", "[]", '{"item":1}']) {
    const req = Readable.from([Buffer.from(body)]);
    req.headers = {
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(body)),
    };
    await new Promise((resolve, reject) =>
      parse(req, {}, (error) => (error ? reject(error) : resolve())),
    );
    assert.equal(check(verify, { req, body }), 200);
    if (body) assert.equal(check(verify, { req }), 401);
  }
});

test("Each signed request is accepted once, including two otherwise identical calls", () => {
  const { verify } = middleware();
  const nonce = crypto.randomBytes(24).toString("hex");
  for (const key of ["Authorization", "X-Tenant-Id", "X-Audit-Signature", "X-Request-Nonce"]) {
    assert.equal(check(verify, { nonce, override: { [key]: "changed" } }), 401);
  }
  assert.equal(check(verify, { nonce }), 200);
  assert.equal(check(verify, { nonce }), 401);
  assert.equal(check(verify), 200);
});

test("The actual panel signer interoperates with the agent for JSON, query strings and downloads", () => {
  const source = fs.readFileSync(
    require("node:path").join(__dirname, "../../src/lib/agent.server.ts"),
    "utf8",
  );
  const signer = source.slice(
    source.indexOf("function signRequest("),
    source.indexOf("export async function agentFetch"),
  );
  const js = require("node:module").stripTypeScriptTypes(signer);
  const sign = compileFunction(js + "\nreturn signRequest;", [
    "createHash",
    "createHmac",
    "randomBytes",
    "Date",
  ])(crypto.createHash, crypto.createHmac, crypto.randomBytes, { now: () => now * 1000 });
  const { verify } = middleware();
  for (const [method, body] of [
    ["POST", {}],
    ["PUT", { value: "ação" }],
    ["GET", undefined],
  ]) {
    const originalUrl = "/fixture?item=a%20b";
    const headers = {
      Authorization: "Bearer synthetic",
      "X-Tenant-Id": "8",
      "X-Audit-Signature": "abc",
    };
    sign(secret, method, originalUrl, JSON.stringify(body) || "", headers);
    const req = {
      method,
      body,
      hasJsonPayload: !!body,
      path: "/fixture",
      originalUrl,
      header: (key) => headers[key],
    };
    let status;
    const res = {
      status(code) {
        status = code;
        return this;
      },
      json() {},
    };
    verify(req, res, () => {
      status = 200;
    });
    assert.equal(status, 200);
    verify(req, res, () => {
      status = 200;
    });
    assert.equal(status, 401);
  }
});
