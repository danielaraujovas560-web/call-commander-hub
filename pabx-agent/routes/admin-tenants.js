const { prepareMutation } = require("../services/audit-transaction");
const { auditedWrite, invalid, writeError } = require("../services/audited-write");
const express = require("express");
const router = express.Router();
const { randomUUID } = require("crypto");
const pool = require("../config/db");
const { requireAdmin } = require("../middleware/admin");

router.get("/admin/tenants", requireAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.tenant_id, c.razao_social FROM clientes c JOIN tenants t ON c.tenant_id = t.id`,
    );
    res.json({ ok: true, tenants: rows });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

function changeLink(add) {
  return async (req, res) => {
    const { user_id, tenant_id, label, is_default = false } = req.body || {};
    if (
      typeof user_id !== "string" ||
      !user_id ||
      !Number.isSafeInteger(tenant_id) ||
      tenant_id <= 0 ||
      typeof is_default !== "boolean" ||
      (label != null && typeof label !== "string")
    )
      return res.status(400).json({ error: "Dados do vínculo inválidos." });
    try {
      await auditedWrite(pool, req, res, async (conn) => {
        const mutation = await prepareMutation(
          conn,
          req,
          add ? "tenants.link" : "tenants.unlink",
          user_id,
          {
            specAction: "users.update",
            context: { auditTenant: tenant_id },
          },
        );
        if (add) {
          const [tenants] = await conn.query("SELECT id FROM tenants WHERE id=? FOR UPDATE", [
            tenant_id,
          ]);
          if (!tenants.length) throw invalid(404, "Cliente não encontrado.");
          if (is_default)
            await conn.query("UPDATE tenants_link SET is_default=0 WHERE user_id=?", [user_id]);
          await conn.query(
            "INSERT INTO tenants_link (id,user_id,tenant_id,label,is_default) VALUES (?,?,?,?,?)",
            [randomUUID(), user_id, tenant_id, label || null, is_default ? 1 : 0],
          );
        } else {
          const [result] = await conn.query(
            "DELETE FROM tenants_link WHERE user_id=? AND tenant_id=?",
            [user_id, tenant_id],
          );
          if (result.affectedRows !== 1) throw invalid(404, "Vínculo não encontrado.");
        }
        return { mutation };
      });
      return res.json({ ok: true });
    } catch (error) {
      return writeError(res, error);
    }
  };
}

router.post("/admin/tenant-links", requireAdmin, changeLink(true));
router.delete("/admin/tenant-links", requireAdmin, changeLink(false));

module.exports = router;
