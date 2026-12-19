// Opt-in retention, bounded batches, environment-scoped policy.
const allowed = [0, 30, 60, 90, 180, 365];
const { origin } = require("./audit-origin");
function createRetention({
  pool,
  audit,
  dev = process.env.DIAGNOSTICS_SIMULATION === "true",
  interval = 3600000,
  batch = 500,
  maxBatches = 10,
}) {
  const key = dev ? "auditoria.retencao.dev" : "auditoria.retencao",
    table = dev ? "audit_admin_events_dev" : "audit_admin_events";
  let running = false,
    timer = null,
    lastRun = null,
    lastDeleted = 0,
    lastError = false;
  function parse(rows) {
    if (!rows.length) return 0;
    if (rows.length !== 1) throw Error("Política duplicada");
    const raw = String(rows[0].valor);
    if (!/^\d+$/.test(raw) || !allowed.includes(Number(raw))) throw Error("Política inválida");
    return Number(raw);
  }
  async function load(conn = pool, lock = false) {
    const [rows] = await conn.query(
      "SELECT id,valor FROM config_geral WHERE chave=?" + (lock ? " FOR UPDATE" : ""),
      [key],
    );
    return { days: parse(rows), rows };
  }
  function statusAt(days) {
    return {
      days,
      environment: dev ? "dev" : "production",
      lastRun,
      lastDeleted,
      lastError,
      running,
    };
  }
  async function status() {
    return statusAt((await load()).days);
  }
  async function save(req, res) {
    const days = req.body?.days;
    if (!allowed.includes(days) || (days > 0 && req.body?.confirm !== true))
      throw Object.assign(Error("Confirme a política de retenção."), { status: 400 });
    await audit.init();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const previous = await load(conn, true);
      if (previous.rows.length)
        await conn.query("UPDATE config_geral SET valor=? WHERE id=?", [
          String(days),
          previous.rows[0].id,
        ]);
      else
        await conn.query(
          "INSERT INTO config_geral (chave,valor,tipo,descricao) VALUES (?,?,'INT',?)",
          [key, String(days), "Retenção de auditoria em dias (0 = ilimitada)"],
        );
      const after = await load(conn, true);
      if (after.days !== days) throw Error("Política não confirmada");
      await audit.recordInTransaction(conn, {
        ...origin(req),
        action: "audit.retention",
        actorId: req.userId,
        actorRole: req.role,
        status: 200,
        confirmed: true,
        resourceId: key,
        changes: { key: "auditoria.retencao", before: previous.days, after: days },
      });
      await conn.commit();
      audit.committed();
      res.locals.adminAudit = { auditCommitted: true };
    } catch (e) {
      await conn.rollback().catch(() => {});
      throw e;
    } finally {
      conn.release();
    }
    return statusAt(days);
  }
  async function sweep() {
    if (running) return;
    running = true;
    lastDeleted = 0;
    lastError = false;
    try {
      await audit.init();
      for (let i = 0; i < maxBatches; i++) {
        const conn = await pool.getConnection();
        let removed = 0;
        try {
          await conn.beginTransaction();
          const { days } = await load(conn, true);
          if (days) {
            const [result] = await conn.query(
              "DELETE FROM " +
                table +
                " WHERE created_at<DATE_SUB(NOW(),INTERVAL ? DAY) ORDER BY created_at,id LIMIT ?",
              [days, batch],
            );
            removed = result.affectedRows;
          }
          await conn.commit();
        } catch (e) {
          await conn.rollback().catch(() => {});
          throw e;
        } finally {
          conn.release();
        }
        lastDeleted += removed;
        if (removed < batch) break;
      }
    } catch {
      lastError = true;
      console.warn("[Audit] Falha na rotina de retenção.");
    } finally {
      lastRun = new Date().toISOString();
      running = false;
    }
  }
  function start() {
    if (timer) return;
    timer = setInterval(() => void sweep(), interval);
    timer.unref?.();
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }
  return { status, save, sweep, start, stop };
}
module.exports = { createRetention, allowed };
