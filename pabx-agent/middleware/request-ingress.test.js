const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { trustLocalProxy, requestIngress, jsonBody, parserError } = require("./request-ingress");

function response() {
  return Object.assign(new EventEmitter(), {
    status(code) {
      this.code = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
    },
    set() {},
  });
}

test("Only the immediate loopback peer can identify the forwarded client", () => {
  for (const address of ["::1", "127.0.0.1", "::ffff:127.0.0.1"]) {
    assert.ok(trustLocalProxy(address, 0));
    assert.equal(trustLocalProxy(address, 1), false);
  }
  for (const address of ["192.0.2.1", "2001:db8::1", "127.0.0.1.invalid"]) {
    assert.equal(trustLocalProxy(address, 0), false);
  }
});

test("Configured Origins are exact and originless requests remain available", () => {
  const ingress = requestIngress("capacitor://localhost,https://panel.example");
  for (const origin of [undefined, "capacitor://localhost", "https://panel.example"]) {
    let called = false;
    ingress({ headers: { origin } }, response(), () => {
      called = true;
    });
    assert.ok(called);
  }
  const denied = response();
  ingress(
    { headers: { origin: "https://panel.example.invalid", "x-signature-v2": "ignored" } },
    denied,
    () => assert.fail(),
  );
  assert.equal(denied.code, 403);
});

test("JSON uses the small parser unless the exact upload route passes its precheck", () => {
  const parsers = [];
  const express = {
    json(options) {
      parsers.push(options);
      return (_, res) => {
        res.limit = options.limit;
      };
    },
  };
  const verify = () => {};
  const apply = jsonBody(express, verify, { limit: 32 * 1024 ** 2, jwtSecret: "fixture" });
  const call = (method, path, headers = {}) => {
    const res = response();
    apply({ method, path, headers }, res);
    return res;
  };
  assert.equal(call("POST", "/ramais").limit, 1024 ** 2);
  assert.equal(call("PUT", "/audios/normal").limit, 1024 ** 2);
  assert.equal(call("POST", "/audios/normal/extra").limit, 1024 ** 2);
  assert.equal(call("POST", "/AuDiOs/normal/").code, 401);
  assert.equal(call("POST", "/audios/musica_espera").code, 401);
  assert.deepEqual(
    parsers.map(({ inflate, verify }) => [inflate, verify]),
    [
      [false, verify],
      [false, verify],
    ],
  );
});

test("Parser errors preserve status and omit body contents", () => {
  for (const [type, code] of [
    ["entity.too.large", 413],
    ["entity.parse.failed", 400],
    ["encoding.unsupported", 415],
  ]) {
    const res = response();
    assert.ok(parserError({ type, body: "private synthetic value" }, res));
    assert.equal(res.code, code);
    assert.doesNotMatch(JSON.stringify(res.payload), /private synthetic value/);
  }
});
