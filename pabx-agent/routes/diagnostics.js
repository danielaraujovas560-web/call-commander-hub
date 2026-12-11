const router = require("express").Router();
const { requireAdmin } = require("../middleware/admin");
const { getPage } = require("../services/diagnostics");

router.get("/admin/diagnostics", (req, res, next) => {
  if (req.authType !== "user" || !req.userId) return res.status(403).json({ error: "Acesso negado." });
  next();
}, requireAdmin, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try { res.json(await getPage(req.query)); }
  catch { res.status(503).json({ error: "Diagnóstico indisponível." }); }
});

module.exports = router;
