const router = require("express").Router();
const { requireAdmin } = require("../middleware/admin");
const audit = require("../services/admin-audit-instance");
const { origin } = require("../services/audit-origin");
router.get(
  "/admin/audit",
  (req, res, next) => {
    if (req.authType !== "user" || !req.userId)
      return res.status(403).json({ error: "Acesso negado." });
    next();
  },
  requireAdmin,
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      res.json(await audit.list(req.query));
    } catch {
      res.status(503).json({ error: "Auditoria indisponível ou filtros inválidos." });
    }
  },
);
router.get(
  "/admin/audit/status",
  (req, res, next) => {
    if (req.authType !== "user" || !req.userId)
      return res.status(403).json({ error: "Acesso negado." });
    next();
  },
  requireAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(audit.snapshot());
  },
);
router.get(
  "/admin/audit/export",
  (req, res, next) => {
    if (req.authType !== "user" || !req.userId)
      return res.status(403).json({ error: "Acesso negado." });
    next();
  },
  requireAdmin,
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const format = req.query.format;
      if (format === "csv" || format === "xlsx")
        res.locals.adminAudit = { resourceId: "auditoria." + format };
      const file = await require("../services/audit-export").exportAudit(audit, req.query, format);
      const recorded = await audit.record({
        ...origin(req),
        action: "audit.export",
        actorId: req.userId,
        actorRole: req.role,
        resourceId: "auditoria." + format,
        status: 200,
        confirmed: true,
      });
      if (!recorded)
        return res.status(503).json({ error: "Não foi possível registrar a exportação." });
      res.locals.adminAudit.auditCommitted = true;
      res.json(file);
    } catch (e) {
      res.status([400, 422, 429].includes(e.status) ? e.status : 503).json({
        error: [400, 422, 429].includes(e.status)
          ? e.message
          : "Exportação indisponível ou filtros inválidos.",
      });
    }
  },
);
const retention = require("../services/audit-retention-instance");
const userOnly = (req, res, next) =>
  req.authType === "user" && req.userId
    ? next()
    : res.status(403).json({ error: "Acesso negado." });
router.get("/admin/audit/retention", userOnly, requireAdmin, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(await retention.status());
  } catch {
    res.status(503).json({ error: "Política indisponível." });
  }
});
router.put("/admin/audit/retention", userOnly, requireAdmin, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(await retention.save(req, res));
  } catch (e) {
    res
      .status(e.status === 400 ? 400 : 503)
      .json({ error: e.status === 400 ? e.message : "Não foi possível salvar a política." });
  }
});
module.exports = router;
