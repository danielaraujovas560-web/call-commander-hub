const test = require("node:test"),
  assert = require("node:assert/strict"),
  { EventEmitter } = require("node:events");
const { createDispatcher } = require("./ami-dispatcher");
const { createReadyHandler } = require("./ari-ready-handler");
test("concurrent AMI subscriptions share one physical listener and can all be removed", () => {
  const emitter = new EventEmitter(),
    dispatcher = createDispatcher(emitter);
  let hits = 0;
  const unsub = Array.from({ length: 100 }, () => dispatcher.subscribe(() => hits++));
  assert.equal(emitter.listenerCount("managerevent"), 1);
  emitter.emit("managerevent", {});
  assert.equal(hits, 100);
  unsub.forEach((fn) => fn());
  assert.equal(dispatcher.count(), 0);
  emitter.emit("managerevent", {});
  assert.equal(hits, 100);
});
test("AMI subscriber errors do not interrupt other subscribers", async () => {
  const emitter = new EventEmitter(),
    errors = [],
    dispatcher = createDispatcher(emitter, (e) => errors.push(e.message));
  let hits = 0;
  dispatcher.subscribe(() => {
    throw Error("sync");
  });
  dispatcher.subscribe(async () => {
    throw Error("async");
  });
  dispatcher.subscribe(() => hits++);
  emitter.emit("managerevent", {});
  await Promise.resolve();
  assert.equal(hits, 1);
  assert.deepEqual(errors, ["sync", "async"]);
});
test("concurrent ARI callbacks initialize once and coalesce reconciliation", async () => {
  let init = 0,
    logs = 0,
    reconcile = 0,
    release;
  const gate = new Promise((r) => (release = r)),
    client = {};
  const ready = createReadyHandler({
    initialize: async () => {
      init++;
      await gate;
    },
    onInitialized: () => logs++,
    reconcile: async () => {
      reconcile++;
    },
  });
  const a = ready(client),
    b = ready(client);
  release();
  await Promise.all([a, b]);
  assert.equal(init, 1);
  assert.equal(logs, 1);
  await Promise.all([ready(client, { reconectado: true }), ready(client, { reconectado: true })]);
  assert.equal(reconcile, 1);
  await ready({});
  assert.equal(init, 2);
});

test("AMI drops readiness on close and restores a new generation after a callback in flight", async () => {
  const { createAmiLifecycle } = require("./ami-lifecycle");
  const emitter = new EventEmitter(),
    errors = [],
    calls = [];
  const lifecycle = createAmiLifecycle(emitter, { onError: (error) => errors.push(error.message) });
  let release;
  const first = new Promise((resolve) => {
    release = resolve;
  });
  emitter.emit("connect");
  lifecycle.setCallback(async (isCurrent) => {
    calls.push(isCurrent);
    if (calls.length === 1) {
      await first;
      throw Error("synthetic");
    }
  });
  assert.equal(lifecycle.ready(), true);
  emitter.emit("connect");
  assert.equal(calls.length, 1);
  emitter.emit("close");
  assert.equal(lifecycle.ready(), false);
  emitter.emit("end");
  emitter.emit("connect");
  assert.equal(calls.length, 1);
  assert.equal(calls[0](), false);
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 2);
  assert.equal(calls[1](), true);
  assert.deepEqual(errors, ["synthetic"]);
  emitter.emit("error", Error("down"));
  assert.equal(lifecycle.ready(), false);
});

test("ARI reconciles once per recovery and ignores retired clients", async () => {
  const { compileFunction } = require("node:vm");
  const source = require("node:fs").readFileSync(require.resolve("../ari"), "utf8");
  const module = {};
  const clients = [],
    timers = [],
    calls = [];
  const logger = Object.fromEntries(
    ["debug", "info", "warn", "error"].map((key) => [key, () => {}]),
  );
  const ari = {
    async connect() {
      const socket = new EventEmitter();
      socket.stop = () => {
        socket.stopped = true;
      };
      socket.start = async () => socket.emit("WebSocketConnected");
      clients.push(socket);
      return socket;
    },
  };
  compileFunction(source, ["require", "module", "setTimeout"])(
    (id) => ({ "ari-client": ari, "./utils/logger": logger })[id],
    module,
    (fn) => {
      timers.push(fn);
    },
  );
  const service = module.exports;
  service.setAriClientHandler(async (socket, { reconectado }) => calls.push([socket, reconectado]));
  const first = await service.connectARI();
  first.emit("WebSocketConnected");
  assert.deepEqual(calls, [[first, false]]);
  first.emit("WebSocketReconnecting");
  assert.equal(service.getDiagnosticsAri().websocketStatus, "unavailable");
  first.emit("WebSocketConnected");
  first.emit("WebSocketConnected");
  assert.deepEqual(calls, [
    [first, false],
    [first, true],
  ]);
  first.emit("WebSocketMaxRetries");
  first.emit("WebSocketMaxRetries");
  assert.equal(first.stopped, true);
  assert.equal(timers.length, 1);
  await timers.shift()();
  const second = clients[1];
  assert.equal(service.getDiagnosticsAri().client, second);
  first.emit("WebSocketReconnecting");
  first.emit("WebSocketConnected");
  assert.equal(service.getDiagnosticsAri().websocketStatus, "online");
  assert.deepEqual(calls, [
    [first, false],
    [first, true],
    [second, false],
  ]);
});
