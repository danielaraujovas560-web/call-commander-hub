const { createEngine } = require("./alerts"),
  { openStore } = require("./alert-store");
function runScenario() {
  const db = openStore(":memory:");
  try {
    let e = createEngine(),
      at = Date.now();
    const steps = [];
    function sample(value) {
      for (let n = 0; n < 3; n++) {
        at++;
        e.ingest(
          [{ key: "sim.cpu", label: "CPU simulada", value, warning: 80, critical: 95, at }],
          at,
        );
      }
    }
    function step(label) {
      steps.push({ label, ...e.snapshot() });
    }
    sample(85);
    step("Abertura");
    sample(98);
    step("Escalonamento");
    e.acknowledge(1, "simulador", at);
    step("Reconhecimento");
    db.save(e.exportState());
    e = createEngine();
    e.restore(db.load());
    step("Restauração");
    sample(20);
    step("Recuperação");
    return { simulated: true, steps };
  } finally {
    db.close();
  }
}
module.exports = { runScenario };
