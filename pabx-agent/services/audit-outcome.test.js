const test = require("node:test"),
  assert = require("node:assert/strict");
const { state, attemptedFields, validDate } = require("./audit-outcome");
const { normalize } = require("./admin-audit");
test("bare HTTP success does not prove a mutation", () => {
  assert.equal(state({ action: "extensions.update", status: 200 }, null).outcome, "unverified");
  assert.equal(
    state({ action: "extensions.update", status: 200, confirmed: true }, null).outcome,
    "success",
  );
  assert.equal(
    state(
      { action: "extensions.update", status: 200 },
      { mode: "transactional", fields: [{ state: "unchanged" }] },
    ).outcome,
    "unchanged",
  );
  assert.equal(
    state(
      { action: "extensions.update", status: 200 },
      { mode: "observed", fields: [{ state: "changed" }] },
    ).outcome,
    "observed",
  );
});
test("failure records safe field names not values", () => {
  const e = normalize({
    action: "extensions.update",
    status: 400,
    attempted: attemptedFields("extensions.update", {
      nome: "Bob",
      senha: "hidden",
      arbitrary_secret: "sensitive",
    }),
  });
  assert.deepEqual(e.attempted, ["nome", "senha"]);
  assert.equal(e.outcome, "failure");
  assert.equal(e.errorCode, "validation");
  assert.ok(!JSON.stringify(e).includes("hidden"));
});
test("date validation rejects invalid dates", () => {
  assert.equal(validDate("2026-02-30"), false);
  assert.equal(validDate("2026-12-14"), true);
});
