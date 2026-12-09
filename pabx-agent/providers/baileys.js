const fs = require("fs");
const path = require("path");
const pino = require("pino");
const QRCode = require("qrcode");
const pool = require("../config/db");

const SESSIONS_DIR =
  process.env.BAILEYS_SESSIONS_DIR || path.join(__dirname, "../.baileys-sessions");
if (!fs.existsSync(SESSIONS_DIR)) {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
}

// Map<integracaoId, { sock, tenantId, status, qrBase64, numero, nome, updatedAt }>
const sessions = new Map();
// Cache das mensagens enviadas para atender pedidos de retry do protocolo Signal
const sentMessages = new Map();
const logger = pino({ level: "silent" });

let cachedWaVersion = null;
let baileysModule = null;
async function getBaileys() {
  if (!baileysModule) {
    baileysModule = await import("@whiskeysockets/baileys");
  }
  return baileysModule;
}

function getSessionDir(integracaoId) {
  return path.join(SESSIONS_DIR, `int_${integracaoId}`);
}

async function syncDbStatus(integracaoId, status, numero = null, nome = null) {
  try {
    await pool.query(
      `UPDATE integracao_whatsapp_baileys
       SET
         status = ?,
         numero_conectado = COALESCE(?, numero_conectado),
         nome_perfil = COALESCE(?, nome_perfil)
       WHERE integracao_id = ?`,
      [status, numero, nome, integracaoId],
    );
  } catch (err) {
    console.error(`[Baileys][${integracaoId}] Erro ao atualizar status no DB:`, err.message);
  }
}

async function clearDbConnection(integracaoId) {
  try {
    await pool.query(
      `UPDATE integracao_whatsapp_baileys
       SET status = 'disconnected', numero_conectado = NULL, nome_perfil = NULL
       WHERE integracao_id = ?`,
      [integracaoId],
    );
  } catch (err) {
    console.error(`[Baileys][${integracaoId}] Erro ao limpar conexão no DB:`, err.message);
  }
}

async function startSession(integracaoId, tenantId) {
  const id = Number(integracaoId);
  const existing = sessions.get(id);

  if (existing && (existing.status === "connected" || existing.status === "qr_ready")) {
    return getSessionState(id);
  }

  const sessionDir = getSessionDir(id);
  const sessionData = existing || {
    sock: null,
    tenantId,
    status: "connecting",
    qrBase64: null,
    numero: null,
    nome: null,
    updatedAt: Date.now(),
  };
  sessionData.status = "connecting";
  sessionData.updatedAt = Date.now();
  sessions.set(id, sessionData);
  await syncDbStatus(id, "connecting");

  try {
    const {
      default: makeWASocket,
      useMultiFileAuthState,
      DisconnectReason,
      fetchLatestWaWebVersion,
      fetchLatestBaileysVersion,
      Browsers,
    } = await getBaileys();

    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);

    if (!cachedWaVersion) {
      try {
        const fetched = await fetchLatestWaWebVersion({});
        if (fetched?.version) {
          cachedWaVersion = fetched.version;
          console.log(`[Baileys][${id}] Versão WA Web (live) obtida:`, cachedWaVersion);
        }
      } catch (_) {}

      if (!cachedWaVersion) {
        try {
          const fallback = await fetchLatestBaileysVersion();
          cachedWaVersion = fallback.version;
          console.log(`[Baileys][${id}] Versão WA Web (fallback) obtida:`, cachedWaVersion);
        } catch (verErr) {
          console.warn(
            `[Baileys][${id}] Falha ao buscar versão WA, usando padrão:`,
            verErr.message,
          );
        }
      }
    }

    const sock = makeWASocket({
      ...(cachedWaVersion ? { version: cachedWaVersion } : {}),
      auth: state,
      logger,
      browser: Browsers.macOS("Chrome"),
      printQRInTerminal: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      generateHighQualityLinkPreview: false,
      getMessage: async (key) => {
        if (!key?.id) return undefined;
        return sentMessages.get(key.id);
      },
    });

    sessionData.sock = sock;

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("messages.update", (updates) => {
      for (const u of updates) {
        if (u.update?.status) {
          console.log(`[Baileys][${id}] Status da msg ${u.key?.id}:`, u.update.status);
        }
      }
    });

    sock.ws.on("CB:ack,class:message", (node) => {
      if (node?.attrs?.error) {
        console.error(`[Baileys][${id}] Servidor WhatsApp recusou mensagem:`, node.attrs);
      }
    });

    sock.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        sessionData.status = "qr_ready";
        sessionData.qrBase64 = await QRCode.toDataURL(qr, { width: 280, margin: 1 });
        sessionData.updatedAt = Date.now();
        await syncDbStatus(id, "qr_ready");
      }

      if (connection === "open") {
        const rawId = sock.user?.id || "";
        const numero = rawId.split(":")[0].split("@")[0] || null;
        const nome = sock.user?.name || null;

        sessionData.status = "connected";
        sessionData.qrBase64 = null;
        sessionData.numero = numero;
        sessionData.nome = nome;
        sessionData.updatedAt = Date.now();

        await syncDbStatus(id, "connected", numero, nome);
        console.log(`[Baileys][${id}] Conectado (${numero})`);
      }

      if (connection === "close") {
        const err = lastDisconnect?.error;
        const statusCode = err?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;

        console.warn(`[Baileys][${id}] Conexão fechada:`, {
          statusCode,
          motivo: err?.message || "desconhecido",
        });

        sessionData.qrBase64 = null;
        sessionData.updatedAt = Date.now();

        if (loggedOut) {
          console.log(`[Baileys][${id}] Desconectado pelo aparelho. Limpando sessão.`);
          sessions.delete(id);
          fs.rmSync(sessionDir, { recursive: true, force: true });
          await clearDbConnection(id);
        } else {
          if (statusCode === 405) {
            cachedWaVersion = null;
          }
          const delayMs = statusCode === 405 ? 30000 : 5000;
          sessionData.status = "connecting";
          await syncDbStatus(id, "connecting");
          setTimeout(() => startSession(id, tenantId), delayMs);
        }
      }
    });
  } catch (err) {
    console.error(
      `[Baileys][${id}] Erro ao iniciar sessão, tentando novamente em 10s:`,
      err.message,
    );
    sessionData.status = "connecting";
    setTimeout(() => startSession(id, tenantId), 10000);
  }

  return getSessionState(id);
}

function getSessionState(integracaoId) {
  const s = sessions.get(Number(integracaoId));
  if (!s) {
    return { status: "disconnected", qrBase64: null, numero: null, nome: null };
  }
  return {
    status: s.status,
    qrBase64: s.qrBase64,
    numero: s.numero,
    nome: s.nome,
  };
}

async function stopSession(integracaoId) {
  const id = Number(integracaoId);
  const s = sessions.get(id);

  if (s?.sock) {
    try {
      await s.sock.logout();
    } catch (_) {}
    try {
      s.sock.end();
    } catch (_) {}
  }

  sessions.delete(id);
  fs.rmSync(getSessionDir(id), { recursive: true, force: true });
  await clearDbConnection(id);
  return { status: "disconnected", qrBase64: null, numero: null, nome: null };
}

async function sendMessage(integracaoId, telefone, texto) {
  const id = Number(integracaoId);
  const s = sessions.get(id);

  if (!s || s.status !== "connected" || !s.sock) {
    throw new Error("A sessão Baileys desta integração não está conectada.");
  }

  let digits = String(telefone).replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }
  if (digits.length < 12) {
    throw new Error(`Número inválido para WhatsApp: ${telefone}`);
  }

  const candidatos = [`${digits}@s.whatsapp.net`];
  if (digits.startsWith("55") && digits.length === 13 && digits[4] === "9") {
    candidatos.push(`${digits.slice(0, 4)}${digits.slice(5)}@s.whatsapp.net`);
  } else if (digits.startsWith("55") && digits.length === 12) {
    candidatos.push(`${digits.slice(0, 4)}9${digits.slice(4)}@s.whatsapp.net`);
  }

  const checks = await s.sock.onWhatsApp(...candidatos);
  const encontrado = Array.isArray(checks) ? checks.find((c) => c?.exists) : null;

  if (!encontrado?.jid) {
    throw new Error(`Número não possui conta ativa no WhatsApp: ${telefone}`);
  }

  const result = await s.sock.sendMessage(encontrado.jid, { text: texto });

  if (result?.key?.id && result?.message) {
    sentMessages.set(result.key.id, result.message);
    setTimeout(() => sentMessages.delete(result.key.id), 5 * 60 * 1000);
  }

  console.log(`[Baileys][${id}] Mensagem enviada:`, {
    input: telefone,
    jidResolvido: encontrado.jid,
    messageId: result?.key?.id,
  });

  return {
    success: true,
    messageId: result?.key?.id,
    jid: encontrado.jid,
  };
}

async function restoreConnectedSessions() {
  try {
    const [rows] = await pool.query(
      `SELECT b.integracao_id, i.tenant_id
       FROM integracao_whatsapp_baileys b
       INNER JOIN integracoes i ON i.id = b.integracao_id
       WHERE b.status IN ('connected', 'connecting')
         AND i.ativo = 1`,
    );
    for (const row of rows) {
      if (fs.existsSync(getSessionDir(row.integracao_id))) {
        console.log(`[Baileys] Restaurando sessão #${row.integracao_id}...`);
        startSession(row.integracao_id, row.tenant_id);
      } else {
        await clearDbConnection(row.integracao_id);
      }
    }
  } catch (err) {
    console.error("[Baileys] Erro ao restaurar sessões no boot:", err.message);
  }
}

module.exports = {
  startSession,
  getSessionState,
  stopSession,
  sendMessage,
  restoreConnectedSessions,
};
