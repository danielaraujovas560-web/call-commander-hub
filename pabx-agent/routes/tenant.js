const { prepareMutation } = require("../services/audit-transaction");
const { auditedWrite, writeError } = require("../services/audited-write");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const { resolveTenantId } = require("../utils/tenant");
const { requireAdmin } = require("../middleware/admin"); // Importante importar o middleware de admin

router.get("/tenant/resolve", async (req, res) => {
  try {
    const override = req.query.tenant_id != null ? Number(req.query.tenant_id) : undefined;
    const tenantId = await resolveTenantId(req.userId, req.role, override);
    res.json({ tenant_id: tenantId });
  } catch (e) {
    res.status(403).json({ error: String(e.message || e) });
  }
});

router.get("/my/tenants", async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT tenant_id, label, is_default FROM tenants_link
       WHERE user_id = ? ORDER BY is_default DESC, created_at DESC LIMIT 10`,
      [req.userId],
    );
    res.json({ tenants: rows.map((r) => ({ ...r, is_default: !!r.is_default })) });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

router.post("/tenants", requireAdmin, async (req, res) => {
  const { id, nome } = req.body || {};
  const tenant = Number(id);
  if (!Number.isSafeInteger(tenant) || tenant < 1 || typeof nome !== "string" || !nome.trim())
    return res.status(400).json({ error: "id e nome obrigatórios" });
  try {
    await auditedWrite(pool, req, res, async conn => {
      const [rows] = await conn.query("SELECT id FROM tenants WHERE id=? FOR UPDATE", [tenant]);
      const operation = rows.length ? "update" : "create";
      const mutation = await prepareMutation(conn, req, "tenants.upsert", tenant, {
        operation, specAction: "tenants." + operation, context: { auditTenant: tenant },
      });
      const name = nome.trim().slice(0, 50);
      if (rows.length) await conn.query("UPDATE tenants SET nome=? WHERE id=?", [name, tenant]);
      else await conn.query("INSERT INTO tenants (id,nome) VALUES (?,?)", [tenant, name]);
      return { mutation };
    });
    res.json({ ok: true });
  } catch (error) { return writeError(res, error); }
});

router.get("/tenants", requireAdmin, async (_req, res) => {
  try {
    const [rows] = await pool.query(`SELECT id, nome FROM tenants ORDER BY id`);
    res.json({ tenants: rows });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

module.exports = router;
