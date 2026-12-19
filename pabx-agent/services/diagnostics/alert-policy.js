const metrics = {
  cpu: { label: "CPU", unit: "%", max: 100, warning: 80, critical: 95 },
  ram: { label: "RAM", unit: "%", max: 100, warning: 80, critical: 95 },
  disk: { label: "Disco", unit: "%", max: 100, warning: 80, critical: 95 },
  "db.connections": { label: "Conexões MariaDB", unit: "%", max: 100, warning: 75, critical: 90 },
  "ami.latency": { label: "Latência AMI", unit: "ms", max: 60000, warning: 100, critical: 300 },
  "ari.latency": { label: "Latência ARI", unit: "ms", max: 60000, warning: 100, critical: 300 },
  fd: { label: "Descritores por processo", unit: "%", max: 100, warning: 75, critical: 90 },
  task: { label: "Ocupação por fila de tarefas", unit: "%", max: 100, warning: 75, critical: 100 },
  trunk: { label: "Latência dos troncos", unit: "ms", max: 60000, warning: 150, critical: 300 },
  "rtp.loss": { label: "Perda RTP máxima", unit: "%", max: 100, warning: 3, critical: 5 },
  "rtp.jitter": { label: "Jitter RTP máximo", unit: "ms", max: 60000, warning: 30, critical: 50 },
};
const rangeFields = ["warning", "critical", "margin"];
const sampleFields = ["confirmSamples", "recoverySamples"];
const auditKeys = [
  ...sampleFields.map((field) => "alertPolicy." + field),
  ...Object.keys(metrics).flatMap((key) =>
    rangeFields.map((field) => `alertPolicy.${key}.${field}`),
  ),
];

function defaults() {
  return {
    confirmSamples: 3,
    recoverySamples: 3,
    thresholds: Object.fromEntries(
      Object.entries(metrics).map(([key, { warning, critical }]) => [
        key,
        { warning, critical, margin: 0 },
      ]),
    ),
  };
}

function validate(input) {
  const fail = (message) => {
    throw Object.assign(Error(message), { status: 400 });
  };
  const exact = (object, keys) =>
    object &&
    typeof object === "object" &&
    !Array.isArray(object) &&
    Object.keys(object).length === keys.length &&
    keys.every((key) => Object.hasOwn(object, key));
  if (
    !exact(input, [...sampleFields, "thresholds"]) ||
    !exact(input.thresholds, Object.keys(metrics))
  )
    fail("Configuração de alertas incompleta.");
  for (const field of sampleFields) {
    const value = input[field];
    if (!Number.isInteger(value) || value < 1 || value > 20)
      fail("Use de 1 a 20 amostras para confirmação e recuperação.");
  }
  const result = {
    confirmSamples: input.confirmSamples,
    recoverySamples: input.recoverySamples,
    thresholds: {},
  };
  for (const [key, metric] of Object.entries(metrics)) {
    const limits = input.thresholds[key];
    if (!exact(limits, rangeFields)) fail(`Confira os limites de ${metric.label}.`);
    const { warning, critical, margin } = limits;
    if (
      ![warning, critical, margin].every(Number.isFinite) ||
      warning <= 0 ||
      warning >= critical ||
      critical > metric.max ||
      margin < 0 ||
      margin >= warning ||
      margin > critical - warning
    )
      fail(`Confira os limites e a margem de recuperação de ${metric.label}.`);
    result.thresholds[key] = { warning, critical, margin };
  }
  return result;
}

function auditProjection(policy) {
  return Object.fromEntries([
    ...sampleFields.map((field) => ["alertPolicy." + field, policy[field]]),
    ...Object.entries(policy.thresholds).flatMap(([key, limits]) =>
      rangeFields.map((field) => [`alertPolicy.${key}.${field}`, limits[field]]),
    ),
  ]);
}

function createPolicyRepository(
  pool,
  { dev = process.env.DIAGNOSTICS_SIMULATION === "true" } = {},
) {
  const key = dev ? "diagnostico.alertas.limites.dev" : "diagnostico.alertas.limites";
  async function read(conn, lock = false) {
    const [rows] = await conn.query(
      "SELECT valor FROM config_geral WHERE chave=? LIMIT 2" + (lock ? " FOR UPDATE" : ""),
      [key],
    );
    if (!rows.length) return defaults();
    if (rows.length !== 1) throw Error("Política duplicada");
    return validate(JSON.parse(rows[0].valor));
  }
  return {
    key,
    load: () => read(pool),
    async save(input, stage) {
      const next = validate(input);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const previous = await read(conn, true);
        await conn.query(
          "INSERT INTO config_geral (chave,valor,tipo,descricao) VALUES (?,?,'JSON',?) ON DUPLICATE KEY UPDATE valor=VALUES(valor)",
          [key, JSON.stringify(next), "Limites do monitor de alertas do diagnóstico"],
        );
        const saved = await read(conn, true);
        if (JSON.stringify(next) !== JSON.stringify(saved)) throw Error("Política não confirmada");
        await stage(conn, previous, saved);
        await conn.commit();
        return saved;
      } catch (error) {
        await conn.rollback().catch(() => {});
        throw error;
      } finally {
        conn.release();
      }
    },
  };
}

module.exports = {
  metrics,
  defaults,
  validate,
  auditKeys,
  auditProjection,
  createPolicyRepository,
};
