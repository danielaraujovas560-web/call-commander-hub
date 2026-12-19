const { origin } = require("../services/audit-origin");
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const router = express.Router();
const pool = require("../config/db");
const requireJwt = require("../middleware/jwt");
const { JWT_SECRET } = process.env;
const audit = require("../services/admin-audit-instance");

router.post("/auth/login", async (req, res) => {
  let authenticated = null;
  res.once("finish", () => {
    void audit
      .record({
        ...origin(req),
        action: "auth.login",
        actorId: authenticated?.id,
        actorRole: authenticated?.role,
        status: res.statusCode,
      })
      .catch(() => {});
  });
  const { email, senha } = req.body || {};
  if (!email || !senha) return res.status(400).json({ error: "email e senha obrigatórios" });
  try {
    const [rows] = await pool.query(
      "SELECT id, nome, email, senha_hash FROM profiles WHERE email = ? LIMIT 1",
      [email],
    );
    if (!rows.length) return res.status(401).json({ error: "credenciais inválidas" });
    const u = rows[0];
    const ok = await bcrypt.compare(senha, u.senha_hash);
    if (!ok) return res.status(401).json({ error: "credenciais inválidas" });

    const [[roleRow]] = await pool.query(
      "SELECT role FROM user_roles WHERE user_id = ? ORDER BY role LIMIT 1",
      [u.id],
    );
    const role = roleRow?.role || "cliente";
    const token = jwt.sign({ sub: String(u.id), role, type: "user" }, JWT_SECRET, {
      expiresIn: "8h",
      algorithm: "HS256",
      jwtid: require("node:crypto").randomUUID(),
    });
    authenticated = { id: String(u.id), role };
    res.json({ token, user: { id: u.id, nome: u.nome, email: u.email, role } });
  } catch (e) {
    res.status(500).json({ error: "Serviço de autenticação indisponível." });
  }
});

router.post("/auth/logout", requireJwt, (req, res) => {
  if (req.authType !== "user" || !req.userId)
    return res.status(403).json({ error: "Acesso negado." });
  res.once("finish", () => {
    void audit
      .record({
        ...origin(req),
        action: "auth.logout",
        actorId: req.userId,
        actorRole: req.role,
        status: res.statusCode,
      })
      .catch(() => {});
  });
  try {
    require("../services/session-state")
      .state()
      .consume("logout:" + req.sessionKey, req.accessExpiry);
    res.json({ ok: true });
  } catch {
    res.status(503).json({ error: "Não foi possível revogar a sessão." });
  }
});

router.get("/auth/me", requireJwt, async (req, res) => {
  try {
    if (req.authType !== "user") return res.sendStatus(403);
    const [rows] = await pool.query("SELECT id, nome, email FROM profiles WHERE id = ?", [
      req.userId,
    ]);
    if (!rows.length) return res.status(404).json({ error: "usuário não encontrado" });
    res.json({ user: { ...rows[0], role: req.role }, role: req.role });
  } catch (e) {
    res.status(500).json({ error: "Serviço de autenticação indisponível." });
  }
});

module.exports = router;
