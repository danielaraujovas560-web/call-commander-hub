const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  compare,
  readRow,
  specFor,
  cleanFieldChanges,
  notificationDiff,
} = require("./audit-snapshots");
test("diff includes unchanged and hides secrets", () => {
  const d = compare(
    { nome: "A", ramal: "12000", senha: "hash-old" },
    { nome: "B", ramal: "12000", senha: "hash-new" },
  );
  assert.deepEqual(
    d.fields.map((f) => [f.key, f.state, f.protected]),
    [
      ["nome", "changed", false],
      ["ramal", "unchanged", false],
      ["senha", "changed", true],
    ],
  );
  assert.ok(!JSON.stringify(d).includes("hash-"));
  assert.equal(compare(null, { nome: "A" }), null);
  assert.equal(compare({ nome: "A" }, { nome: "A", ramal: "1234" }).fields.length, 1);
  assert.equal(compare({ nome: "A" }, null, { operation: "delete" }).fields[0].state, "removed");
});
test("snapshot requires tenant and fixed columns", async () => {
  const calls = [],
    pool = {
      query: async (q, args) => {
        calls.push([q, args]);
        return [[{ nome: "A", senha: "hash" }]];
      },
    };
  const spec = specFor("extensions.update");
  assert.equal(await readRow(pool, spec, "123", 0), undefined);
  assert.equal(calls.length, 0);
  await readRow(pool, spec, "123", 7);
  assert.deepEqual(calls[0][1], ["123", 7]);
  assert.match(calls[0][0].sql, /tenant_id=\?/);
  assert.match(calls[0][0].sql, /SHA2/);
  assert.ok(!calls[0][0].sql.includes("SELECT *"));
});
test("readback masks protected fields and rejects unknown fields", () => {
  const d = cleanFieldChanges({
    mode: "observed",
    fields: [
      { key: "senha", before: "secret", after: "secret2", state: "changed" },
      { key: "unknown", before: "x", after: "y", state: "changed" },
    ],
  });
  assert.equal(d.fields.length, 1);
  assert.equal(d.fields[0].after, null);
});
test("notification diff protects tokens and headers", () => {
  const d = notificationDiff(
    {
      telegram: { token: "old", enabled: false },
      webhook: { headers: { Authorization: "secret" } },
    },
    {
      telegram: { token: "new", enabled: true },
      webhook: { headers: { Authorization: "secret" } },
    },
  );
  assert.equal(d.fields.find((f) => f.key === "telegram.token").state, "changed");
  assert.equal(d.fields.find((f) => f.key === "webhook.headers").state, "unchanged");
  assert.ok(!JSON.stringify(d).includes("secret"));
  assert.ok(!JSON.stringify(d).includes('"new"'));
});

test("transaction rejects incomplete complementary queue snapshot", async () => {
  let calls = 0;
  const pool = {
    query: async () => {
      if (++calls === 1) return [[{ name: "fila" }]];
      throw Error("extra unavailable");
    },
  };
  await assert.rejects(
    readRow(pool, specFor("queues.update"), "fila", 1, { lock: true }),
    /extra unavailable/,
  );
});
