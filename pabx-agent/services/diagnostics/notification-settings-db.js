// Configuration lives in the existing config_geral MariaDB table, never in the SQLite incident/outbox database.
function createRepository(pool, { dev = process.env.DIAGNOSTICS_SIMULATION === "true" } = {}) {
  const moduleKey = dev ? "modulos.diagnostico.dev" : "modulos.diagnostico";
  const detailsKey = dev ? "diagnostico.notificacoes.dev" : "diagnostico.notificacoes";
  const keys = [moduleKey, detailsKey];
  function decode(rows) {
    const values = new Map(rows.map((r) => [r.chave, r.valor]));
    const raw = values.get(detailsKey);
    let details = null;
    if (raw != null && String(raw).trim()) {
      details = JSON.parse(String(raw));
      if (!details || typeof details !== "object" || Array.isArray(details))
        throw Error("Configuração de notificações inválida");
    }
    const flag = values.get(moduleKey);
    return { monitorEnabled: flag == null ? null : String(flag) === "true", details };
  }
  async function load() {
    const [rows] = await pool.query(
      "SELECT chave,valor FROM config_geral WHERE chave IN (?,?)",
      keys,
    );
    return decode(rows);
  }
  async function save(config, options) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query(
        "SELECT id,chave,valor FROM config_geral WHERE chave IN (?,?) FOR UPDATE",
        keys,
      );
      const previous = decode(rows);
      if (options) config = options.merge(previous);
      const existing = new Map(rows.map((r) => [r.chave, r.id]));
      const records = [
        [
          moduleKey,
          config.monitorEnabled ? "true" : "false",
          "BOOLEAN",
          "Ativa o monitoramento de incidentes",
        ],
        [
          detailsKey,
          JSON.stringify({ ...config, monitorEnabled: undefined }),
          "JSON",
          "Configuração administrativa das notificações de diagnóstico",
        ],
      ];
      for (const [key, value, type, description] of records) {
        const id = existing.get(key);
        if (id != null) await conn.query("UPDATE config_geral SET valor=? WHERE id=?", [value, id]);
        else
          await conn.query(
            "INSERT INTO config_geral (chave,valor,tipo,descricao) VALUES (?,?,?,?)",
            [key, value, type, description],
          );
      }
      if (options) {
        const [saved] = await conn.query(
          "SELECT chave,valor FROM config_geral WHERE chave IN (?,?) FOR UPDATE",
          keys,
        );
        const values = new Map(saved.map((row) => [row.chave, row.valor]));
        if (records.some(([key, value]) => values.get(key) !== value))
          throw Error("Gravação de configurações incompleta");
        await options.stage(conn, previous, config);
      }
      await conn.commit();
      return config;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }
  return { load, save, keys };
}
module.exports = { createRepository };
