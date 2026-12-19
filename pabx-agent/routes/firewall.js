const router = require("express").Router();
const { isIP } = require("node:net");
const pool = require("../config/db");
const { bloquearIp, liberarIp } = require("../firewall");
const { requireAdmin } = require("../middleware/admin");
const { prepareMutation } = require("../services/audit-transaction");
const { auditedWrite, writeError, panelUser, observeEffect } = require("../services/audited-write");

router.get("/firewall", panelUser, requireAdmin, async (req, res) => {
  try {
    const [firewall] = await pool.query("SELECT * FROM firewall_ips");
    res.json({ firewall });
  } catch {
    res.status(500).json({ error: "Falha ao consultar firewall." });
  }
});

async function apply(req, row, remove) {
  if (row.tipo !== "BLACKLIST") return {};
  const confirmed = await observeEffect(req, "firewall.apply", row.id, async () => {
    if (isIP(row.ip) !== 4) throw Error("Endereço incompatível com iptables.");
    await (remove ? liberarIp : bloquearIp)(row.ip);
  });
  return { applicationPending: !confirmed };
}

router.post("/firewall", panelUser, requireAdmin, async (req, res) => {
  const { ip, tipo, motivo, expires_at } = req.body || {};
  if (typeof ip !== "string" || !isIP(ip) || !["BLACKLIST", "WHITELIST"].includes(tipo))
    return res.status(400).json({ error: "IP ou lista inválida." });
  if (tipo === "BLACKLIST" && isIP(ip) !== 4)
    return res.status(400).json({ error: "O bloqueio atual aceita apenas endereços IPv4." });
  if (
    (motivo != null && typeof motivo !== "string") ||
    (expires_at != null && typeof expires_at !== "string")
  )
    return res.status(400).json({ error: "Motivo ou validade inválidos." });
  try {
    const id = await auditedWrite(pool, req, res, async (conn) => {
      const [result] = await conn.query(
        "INSERT INTO firewall_ips (ip,tipo,motivo,expires_at) VALUES (?,?,?,?)",
        [ip, tipo, motivo ?? null, expires_at || null],
      );
      const mutation = await prepareMutation(conn, req, "firewall.create", result.insertId, {
        operation: "create",
      });
      return { mutation, value: result.insertId };
    });
    res.json({ ok: true, id, ...(await apply(req, { ip, tipo, id }, false)) });
  } catch (error) {
    return writeError(res, error);
  }
});

router.delete("/firewall/:id", panelUser, requireAdmin, async (req, res) => {
  const { id } = req.params;
  if (!/^[1-9]\d*$/.test(id)) return res.status(400).json({ error: "ID inválido." });
  try {
    const row = await auditedWrite(pool, req, res, async (conn) => {
      const mutation = await prepareMutation(conn, req, "firewall.delete", id, {
        operation: "delete",
      });
      await conn.query("DELETE FROM firewall_ips WHERE id=?", [id]);
      return { mutation, value: mutation.before };
    });
    res.json({ ok: true, ...(await apply(req, row, true)) });
  } catch (error) {
    return writeError(res, error);
  }
});

module.exports = router;
