const test = require("node:test"),
  assert = require("node:assert/strict");
const { prepareMutation, commitMutation } = require("./audit-transaction");
test("mutation audit precedes commit and does not duplicate finish event", async () => {
  const calls = [],
    conn = {
      query: async (q, args) => {
        calls.push("read");
        return [[{ endpoint_id: "12000", nome: calls.length === 1 ? "Antes" : "Depois" }]];
      },
      commit: async () => calls.push("commit"),
    };
  const req = { authType: "user", userId: "u-1", role: "admin", tenantId: 7 },
    res = { locals: {} };
  const m = await prepareMutation(conn, req, "extensions.update", "12000");
  const audit = {
    recordInTransaction: async (c, e) => {
      assert.equal(c, conn);
      assert.equal(e.changes.mode, "transactional");
      assert.equal(e.changes.fields.find((f) => f.key === "nome").state, "changed");
      calls.push("audit");
    },
    committed: () => calls.push("count"),
  };
  await commitMutation(conn, req, res, m, { audit });
  assert.deepEqual(calls, ["read", "read", "audit", "commit", "count"]);
  assert.equal(res.locals.adminAudit.auditCommitted, true);
});
test("unknown resource and audit failure cannot commit", async () => {
  const req = { authType: "user", userId: "u-1", tenantId: 7 },
    res = { locals: {} };
  await assert.rejects(
    prepareMutation({ query: async () => [[]] }, req, "extensions.delete", "12000"),
    (e) => e.status === 404,
  );
  let committed = false;
  const conn = {
    query: async () => [[{ nome: "A" }]],
    commit: async () => {
      committed = true;
    },
  };
  const m = await prepareMutation(conn, req, "extensions.update", "12000");
  await assert.rejects(
    commitMutation(conn, req, res, m, {
      audit: {
        recordInTransaction: async () => {
          throw Error("DB audit down");
        },
      },
    }),
    /DB audit down/,
  );
  assert.equal(committed, false);
});

test("batch stages individual audit rows before a single commit", async () => {
  const { stageMutation, finishMutations } = require("./audit-transaction");
  const events = [],
    conn = {
      query: async (q, args) => [[{ endpoint_id: args[0], nome: "Ramal" }]],
      commit: async () => events.push("commit"),
    };
  const req = { authType: "user", userId: "u", tenantId: 1 },
    res = { locals: {} };
  const audit = {
    recordInTransaction: async (c, e) => events.push(e.resourceId),
    committed: () => events.push("count"),
  };
  for (const id of ["100", "101"]) {
    const m = await prepareMutation(conn, req, "extensions.bulk_create", id, {
      operation: "create",
      specAction: "extensions.create",
    });
    await stageMutation(conn, req, m, { audit });
  }
  assert.deepEqual(events, ["100", "101"]);
  await finishMutations(conn, req, res, 2, { audit });
  assert.deepEqual(events, ["100", "101", "commit", "count", "count"]);
  assert.equal(res.locals.adminAudit.auditCommitted, true);
});

// Keep actual route action literals aligned with registered actions and projections.
test("V9.11 transactional routes use registered audit actions and projections", () => {
  const fs = require("node:fs"),
    path = require("node:path");
  const { actions } = require("./admin-audit"),
    { specFor } = require("./audit-snapshots");
  for (const route of ["ia", "regra-horario", "ura-opcoes"]) {
    const source = fs.readFileSync(path.join(__dirname, "../routes", route + ".js"), "utf8");
    const matches = [...source.matchAll(/prepareMutation\s*\(\s*conn\s*,\s*req\s*,\s*"([^"]+)"/g)];
    assert.equal(matches.length, route === "ia" ? 6 : 3, route);
    for (const [, action] of matches) {
      assert.ok(actions.has(action), route + ": " + action);
      assert.ok(specFor(action), route + ": " + action);
    }
  }
});
