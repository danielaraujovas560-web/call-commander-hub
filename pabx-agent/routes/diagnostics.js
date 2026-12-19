const router = require("express").Router();
const { requireAdmin } = require("../middleware/admin");
const { enabled, simulate } = require("../services/diagnostics/simulation");
const { getPage } = require("../services/diagnostics");

router.get(
  "/admin/diagnostics",
  (req, res, next) => {
    if (req.authType !== "user" || !req.userId)
      return res.status(403).json({ error: "Acesso negado." });
    next();
  },
  requireAdmin,
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (req.query.simulation === "true") {
        if (!enabled()) return res.status(403).json({ error: "Simulação desativada." });
        return res.json(simulate(req.query));
      }
      res.json({ ...(await getPage(req.query)), simulationEnabled: enabled() });
    } catch {
      res.status(503).json({ error: "Diagnóstico indisponível." });
    }
  },
);

router.post(
  "/admin/diagnostics/alerts/:id/ack",
  (req, res, next) => {
    if (req.authType !== "user" || !req.userId)
      return res.status(403).json({ error: "Acesso negado." });
    next();
  },
  requireAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0)
      return res.status(400).json({ error: "ID inválido." });
    const monitor = require("../services/diagnostics").alertMonitor;
    if (!monitor.acknowledge(id, req.userId))
      return res.status(404).json({ error: "Incidente ativo não encontrado." });
    const persistence = monitor.snapshot().persistence;
    if (persistence === "unavailable")
      return res.status(503).json({ error: "Reconhecimento não persistido." });
    res.locals.adminAudit = { confirmed: persistence === "online" };
    res.json({ ok: true, persistence });
  },
);
router.get(
  "/admin/diagnostics/alert-simulation",
  (req, res, next) => {
    if (req.authType !== "user" || !req.userId)
      return res.status(403).json({ error: "Acesso negado." });
    next();
  },
  requireAdmin,
  (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!enabled()) return res.status(403).json({ error: "Simulação desativada." });
    try {
      res.json(require("../services/diagnostics/alert-simulation").runScenario());
    } catch {
      res.status(503).json({ error: "Simulação indisponível." });
    }
  },
);

const admin = (req, res, next) => {
  if (req.authType !== "user" || !req.userId)
    return res.status(403).json({ error: "Acesso negado." });
  next();
};
const manager = () => require("../services/diagnostics");
let metricExportsInProgress = 0;
router.get("/admin/diagnostics/metrics-export", admin, requireAdmin, async (req, res) => {
  res.set("Cache-Control", "no-store");
  const { parseFilters, buildFile } = require("../services/diagnostics/metrics-export");
  let filters;
  try {
    filters = parseFilters(req.query);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  const resourceId = `${filters.group}.${filters.format}.${filters.minutes}min`;
  res.locals.adminAudit = { resourceId };
  if (metricExportsInProgress >= 2)
    return res.status(429).json({ error: "Já há duas exportações em andamento. Tente novamente." });

  metricExportsInProgress++;
  try {
    const diagnostics = manager();
    await diagnostics.getSnapshot();
    const now = Date.now();
    const file = await buildFile(
      diagnostics.metricHistory.select(filters, now),
      filters.format,
      now,
    );
    const audit = require("../services/admin-audit-instance");
    const { origin } = require("../services/audit-origin");
    if (
      !(await audit.record({
        ...origin(req),
        action: "diagnostics.export",
        actorId: req.userId,
        actorRole: req.role,
        resourceId,
        status: 200,
        confirmed: true,
      }))
    )
      return res.status(503).json({ error: "Não foi possível registrar a exportação." });
    res.locals.adminAudit.auditCommitted = true;
    res.json(file);
  } catch {
    res.status(503).json({ error: "Não foi possível exportar as métricas." });
  } finally {
    metricExportsInProgress--;
  }
});
const {
  metrics: alertMetrics,
  defaults: defaultAlertPolicy,
  auditProjection,
} = require("../services/diagnostics/alert-policy");
router.get("/admin/diagnostics/alert-policy", admin, requireAdmin, async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json({
      policy: await manager().alertPolicy.load(),
      metrics: alertMetrics,
      defaults: defaultAlertPolicy(),
    });
  } catch {
    res.status(503).json({ error: "Limites de alertas indisponíveis." });
  }
});
router.put("/admin/diagnostics/alert-policy", admin, requireAdmin, async (req, res) => {
  res.set("Cache-Control", "no-store");
  const audit = require("../services/admin-audit-instance");
  const { compare } = require("../services/audit-snapshots");
  const { origin } = require("../services/audit-origin");
  const repository = manager().alertPolicy;
  try {
    await audit.init();
    const policy = await repository.save(req.body, (conn, before, after) =>
      audit.recordInTransaction(conn, {
        ...origin(req),
        action: "diagnostics.thresholds",
        actorId: req.userId,
        actorRole: req.role,
        resourceId: repository.key,
        status: 200,
        confirmed: true,
        changes: compare(auditProjection(before), auditProjection(after), {
          mode: "transactional",
        }),
      }),
    );
    res.locals.adminAudit = { auditCommitted: true };
    audit.committed();
    res.json({ policy, metrics: alertMetrics, defaults: defaultAlertPolicy() });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    res.status(503).json({ error: "Não foi possível salvar os limites de alertas." });
  }
});
router.get("/admin/diagnostics/notification-settings", admin, requireAdmin, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const svc = manager().notificationService;
    res.json({ ...(await svc.refresh()), baileysStatus: svc.baileyState() });
  } catch {
    res.status(503).json({ error: "Configurações indisponíveis." });
  }
});
router.put("/admin/diagnostics/notification-settings", admin, requireAdmin, async (req, res) => {
  res.set("Cache-Control", "no-store");
  const audit = require("../services/admin-audit-instance");
  const { origin } = require("../services/audit-origin");
  try {
    const saved = await manager().notificationService.save(req.body, {
      stage: (conn, changes) =>
        audit.recordInTransaction(conn, {
          ...origin(req),
          action: "notifications.configure",
          actorId: req.userId,
          actorRole: req.role,
          status: 200,
          confirmed: true,
          changes,
        }),
      committed() {
        res.locals.adminAudit = { auditCommitted: true };
        audit.committed();
      },
    });
    res.json(saved);
  } catch (error) {
    if (res.locals.adminAudit?.auditCommitted) {
      return res
        .status(202)
        .json({ ...manager().notificationService.settings(), applicationPending: true });
    }
    res.status(error.status === 400 ? 400 : 500).json({
      error:
        error.status === 400 ? "Confira os dados de notificação." : "Falha ao salvar notificações.",
    });
  }
});
router.get("/admin/diagnostics/notifications", admin, requireAdmin, (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const svc = manager().notificationService;
    res.json({ ...svc.inbox(req.userId), deliveries: svc.history() });
  } catch {
    res.status(503).json({ error: "Notificações indisponíveis." });
  }
});
router.post("/admin/diagnostics/notifications/:id/read", admin, requireAdmin, (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id))
    return res.status(400).json({ error: "ID inválido." });
  if (!manager().notificationService.markRead(req.params.id, req.userId))
    return res.status(404).json({ error: "Notificação não encontrada." });
  res.locals.adminAudit = { confirmed: true };
  res.json({ ok: true });
});
router.post("/admin/diagnostics/notifications/test", admin, requireAdmin, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const result = await manager().notificationService.testChannel(req.body?.channel);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: String(e.message || e).slice(0, 160) });
  }
});
router.post(
  "/admin/diagnostics/notification-baileys/connect",
  admin,
  requireAdmin,
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      res.json(await manager().notificationService.connect());
    } catch {
      res.status(503).json({ error: "Baileys indisponível." });
    }
  },
);
router.post(
  "/admin/diagnostics/notification-baileys/disconnect",
  admin,
  requireAdmin,
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      res.json(await manager().notificationService.disconnect());
    } catch {
      res.status(503).json({ error: "Baileys indisponível." });
    }
  },
);

module.exports = router;
