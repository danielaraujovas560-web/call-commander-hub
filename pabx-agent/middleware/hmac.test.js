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
  compileFunction(source, ["module", "require", "process", "Date", "console"])(
    mod, require, { env }, { now: () => now * 1000 }, { warn: line => warnings.push(line) });
  return { verify: mod.exports, warnings };
}

function check(verify, { ts = String(now), body = "", req = {}, override = {} } = {}) {
  const method = "POST", originalUrl = "/fixture?item=1";
  const hash = crypto.createHash("sha256").update(body).digest("hex");
  const signature = crypto.createHmac("sha256", secret)
    .update([ts, method, originalUrl, hash].join(".")).digest("hex");
  const headers = { "X-Timestamp": ts, "X-Signature": signature, ...override };
  const response = { status(code) { this.code = code; return this; }, json() {} };
  let calls = 0;
  verify(Object.assign(req, { path: "/fixture", method, originalUrl, header: key => headers[key] }),
    response, () => { calls++; });
  assert.equal(calls, response.code ? 0 : 1);
  return response.code || 200;
}

test("HMAC accepts inclusive clock skew in seconds and rejects stale or future requests", () => {
  for (const [setting, seconds] of [[undefined,30],["0",0],["300",300],["15",15]]) {
    const { verify, warnings } = middleware(setting);
    assert.equal(warnings.length, 0);
    for (const direction of [-1,1]) {
      assert.equal(check(verify, { ts: String(now + direction * seconds) }), 200);
      assert.equal(check(verify, { ts: String(now + direction * (seconds + 1)) }), 401);
    }
  }
});

test("HMAC rejects noncanonical timestamp and signature headers", () => {
  const { verify } = middleware();
  for (const ts of ["", "invalid", String(now * 1000), now + ".0", " " + now, "0" + now, [String(now)]])
    assert.equal(check(verify, { ts }), 401);
  for (const sig of ["", "a", "A".repeat(64), "0".repeat(64), ["abc"]])
    assert.equal(check(verify, { override: { "X-Signature": sig } }), 401);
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

test("Express JSON parser preserves payload presence for the HMAC middleware", async t => {
  let express;
  try { express = require("express"); }
  catch (error) {
    if (error.code === "MODULE_NOT_FOUND" && error.message.startsWith("Cannot find module 'express'"))
      return t.skip("Install agent dependencies for Express integration");
    throw error;
  }
  const { verify } = middleware();
  const parse = express.json({ verify: verify.markJsonPayload });
  for (const body of ["", "{}", "[]", '{"item":1}']) {
    const req = Readable.from([Buffer.from(body)]);
    req.headers = { "content-type": "application/json", "content-length": String(Buffer.byteLength(body)) };
    await new Promise((resolve, reject) => parse(req, {}, error => error ? reject(error) : resolve()));
    assert.equal(check(verify, { req, body }), 200);
    if (body) assert.equal(check(verify, { req }), 401);
  }
});
