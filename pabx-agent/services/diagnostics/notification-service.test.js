const test = require("node:test"),
  assert = require("node:assert/strict");
const { createService } = require("./notification-service");
const { urlCheck, blocked } = require("./notification-http");
function fixture() {
  const saves = [],
    calls = [],
    changes = [];
  let stored = { monitorEnabled: true, details: null };
  const repo = {
    load: async () => stored,
    save: async (config) => {
      saves.push(structuredClone(config));
      stored = { monitorEnabled: config.monitorEnabled, details: structuredClone(config) };
    },
  };
  const baileys = {
    state: () => ({ status: "disconnected", qrBase64: null, number: null }),
    connect: async () => {},
    send: async () => {},
    disconnect: async () => {},
  };
  const service = createService({
    filename: ":memory:",
    repository: repo,
    baileys,
    onMonitorChange: (v) => changes.push(v),
    sender: async (...args) => {
      calls.push(args);
    },
  });
  return { service, saves, calls, changes };
}
test("settings write to MariaDB repository and redact secrets from response", async () => {
  const f = fixture();
  await f.service.start();
  const s = await f.service.save({
    monitorEnabled: false,
    notificationsEnabled: true,
    webhook: {
      enabled: true,
      url: "https://example.com/events",
      headers: { Authorization: "Bearer secret" },
    },
    telegram: { token: "123:secret", enabled: true, chats: "1234" },
  });
  assert.equal(s.monitorEnabled, false);
  assert.equal(s.webhook.headersConfigured, true);
  assert.deepEqual(s.webhook.headers, {});
  assert.equal(s.telegram.token, "");
  assert.equal(s.telegram.tokenConfigured, true);
  assert.equal(f.saves[0].telegram.token, "123:secret");
  assert.equal(f.saves[0].webhook.headers.Authorization, "Bearer secret");
  assert.ok(f.changes.includes(false));
  f.service.stop();
});
test("queues events to SQLite and retries only when enabled", async () => {
  const f = fixture();
  await f.service.start();
  await f.service.save({
    notificationsEnabled: true,
    webhook: { enabled: true, url: "https://example.com/events" },
  });
  f.service.enqueue([
    {
      type: "opened",
      incident: { label: "CPU simulada em teste isolado", severity: "warning", value: 85 },
    },
  ]);
  assert.equal(f.service.inbox("admin").unread, 1);
  assert.equal(f.service.snapshot().pending, 1);
  await f.service.processDue();
  assert.equal(f.service.snapshot().sent, 1);
  assert.equal(f.calls.length, 1);
  const id = f.service.inbox("admin").items[0].id;
  assert.equal(f.service.markRead(id, "admin"), true);
  assert.equal(f.service.inbox("admin").unread, 0);
  await f.service.save({ notificationsEnabled: false });
  f.service.enqueue([{ type: "opened", incident: { label: "RAM", severity: "critical" } }]);
  assert.equal(f.service.snapshot().pending, 0);
  f.service.stop();
});
test("webhook rejects unsafe protocol, local networks and private IPs", () => {
  for (const host of [
    "127.0.0.1",
    "10.0.0.4",
    "169.254.169.254",
    "192.168.1.3",
    "172.16.0.4",
    "::1",
    "::ffff:127.0.0.1",
  ])
    assert.equal(blocked(host), true, host);
  for (const url of [
    "http://example.com",
    "https://localhost/path",
    "https://foo.internal/path",
    "https://example.com:8443/a",
    "https://user:pass@example.com/a",
  ])
    assert.throws(() => urlCheck(url));
  assert.equal(urlCheck("https://example.com/path").hostname, "example.com");
});

test("Baileys pairing is independent of notification activation", async () => {
  let paired = 0;
  const service = createService({
    filename: ":memory:",
    repository: { load: async () => ({ monitorEnabled: false, details: null }) },
    baileys: {
      connect: async () => {
        paired++;
        return { status: "qr_ready" };
      },
    },
  });
  assert.equal(service.settings().baileys.enabled, false);
  assert.equal((await service.connect()).status, "qr_ready");
  assert.equal(paired, 1);
  assert.equal(service.snapshot().enabled, false);
  await assert.rejects(service.testChannel("baileys"), /Canal desativado/);
});

test("HTTP pins DNS, handles Node lookup variants, and returns without following redirects", async () => {
  const { safePost } = require("./notification-http");
  const { EventEmitter } = require("node:events");
  let lookups = 0,
    requests = 0;
  const resolve = async () => {
    lookups++;
    return [{ address: "8.8.8.8", family: 4 }];
  };
  const request = (url, opts, respond) => {
    requests++;
    assert.equal(url.hostname, "example.com");
    assert.equal(opts.agent, false);
    opts.lookup(url.hostname, { all: true }, (err, addresses) => {
      assert.ifError(err);
      assert.deepEqual(addresses, [{ address: "8.8.8.8", family: 4 }]);
    });
    opts.lookup(url.hostname, { all: false }, (err, address, family) => {
      assert.ifError(err);
      assert.equal(address, "8.8.8.8");
      assert.equal(family, 4);
    });
    const req = new EventEmitter();
    req.end = () => respond({ statusCode: 302, destroy() {} });
    return req;
  };
  await assert.rejects(
    safePost("https://example.com/path", {}, {}, "POST", { resolve, request }),
    /Resposta HTTP/,
  );
  assert.equal(lookups, 1);
  assert.equal(requests, 1);
  await assert.rejects(
    safePost("https://example.com/path", {}, {}, "POST", {
      resolve: async () => [
        { address: "8.8.8.8", family: 4 },
        { address: "fe90::1", family: 6 },
      ],
      request,
    }),
    /Destino de rede/,
  );
  assert.equal(requests, 1);
  for (const ip of ["fe90::1", "fec0::1", "2002::1", "::ffff:8.8.8.8", "100.64.0.1", "192.0.2.1"])
    assert.ok(blocked(ip), ip);
  assert.equal(blocked("2606:4700:4700::1111"), false);
  assert.throws(() => urlCheck("https://foo.internal./path"));
});

test("A DNS timeout cannot open a delayed HTTP connection", async () => {
  const { safePost } = require("./notification-http");
  let resolve;
  const dns = new Promise((done) => {
    resolve = done;
  });
  await assert.rejects(
    safePost("https://example.com", {}, {}, "POST", {
      resolve: () => dns,
      request: () => assert.fail("unexpected request"),
      timeoutMs: 15,
    }),
    /Tempo limite/,
  );
  resolve([{ address: "8.8.8.8", family: 4 }]);
  await new Promise((done) => setImmediate(done));
});

test("Changed webhooks cancel stale targets and new send failures do not expose secrets", async () => {
  let now = 1000000;
  const sends = [];
  const service = createService({
    filename: ":memory:",
    clock: () => now,
    repository: { save: async () => {} },
    baileys: {},
    sender: async (_, url) => {
      sends.push(url);
      throw Error("provider included synthetic-secret");
    },
  });
  const event = { type: "opened", incident: { label: "fixture", severity: "warning" } };
  const save = async (url) =>
    service.save({ notificationsEnabled: true, webhook: { enabled: true, url } });
  await save("https://example.com/old?key=synthetic-secret");
  service.enqueue([event]);
  await save("https://example.com/new");
  service.enqueue([event]);
  await service.processDue();
  assert.deepEqual(sends, ["https://example.com/new"]);
  assert.ok(service.history().some((row) => row.state === "cancelled"));
  assert.match(JSON.stringify(service.history()), /Falha na entrega/);
  assert.doesNotMatch(JSON.stringify(service.history()), /synthetic-secret/);
  await assert.rejects(
    service.testChannel("webhook"),
    (error) => error.message === "Falha na entrega",
  );
  now += 86400001;
  await service.processDue();
  assert.equal(service.snapshot().pending, 0);
});

test("Notification backlog is capped while incident inbox remains available", async () => {
  const { service } = fixture();
  await service.save({
    notificationsEnabled: true,
    telegram: {
      enabled: true,
      token: "123:fixture",
      chats: "1,2,3,4,5,6,7,8,9,10",
    },
  });
  const event = { type: "opened", incident: { label: "fixture", severity: "warning" } };
  service.enqueue(Array(101).fill(event));
  assert.equal(service.snapshot().pending, 1000);
  assert.equal(service.snapshot().dropped, 10);
  assert.equal(service.inbox("u").unread, 101);
});
