const express = require("express");
const crypto = require("node:crypto");

const router = express.Router();

const { publicar } = require("../ramal-monitor");
const db = require("../config/db");

const { descriptografarCredenciais } = require("../utils/crypto.service");
const { enviarTemplateMeta } = require("../providers/meta");
const baileys = require("../providers/baileys");
const { sendIncomingCallToRamal } = require("./mobilePush");
const conferenciaAmi = require("../services/conferenciaAmi");

// Evita disparo duplicado caso o Asterisk acione o hangup mais de uma vez para o mesmo linkedid
const recentFallbacks = new Map();
const DEDUP_TTL_MS = 60_000;

function isDuplicateFallback(key) {
  if (!key) return false;
  const now = Date.now();
  for (const [k, exp] of recentFallbacks) {
    if (exp <= now) recentFallbacks.delete(k);
  }
  if (recentFallbacks.has(key)) return true;
  recentFallbacks.set(key, now + DEDUP_TTL_MS);
  return false;
}

function interpolarVariaveis(template, vars) {
  return String(template || "")
    .replace(/\{\{\s*origem\s*\}\}/gi, vars.origem ?? "")
    .replace(/\{\{\s*destino\s*\}\}/gi, vars.destino ?? "")
    .replace(/\{\{\s*linkedid\s*\}\}/gi, vars.linkedid ?? "")
    .replace(/\{\{\s*uniqueid\s*\}\}/gi, vars.linkedid ?? "")
    .replace(/\{\{\s*timestamp\s*\}\}/gi, vars.timestamp ?? "");
}

function internalOnly(req, res, next) {
  const recebida = Buffer.from(req.get("X-Internal-Key") || "");
  const esperada = Buffer.from(process.env.INTERNAL_KEY || "");

  const ok =
    esperada.length > 0 &&
    recebida.length === esperada.length &&
    crypto.timingSafeEqual(recebida, esperada);

  if (!ok) {
    return res.status(403).json({
      error: "Acesso restrito",
    });
  }

  next();
}

router.post("/api/internal/cdr-updated", internalOnly, (req, res) => {
  const { tenantId, endpointIds } = req.body;

  if (tenantId) {
    publicar(String(tenantId), "CDR_UPDATED", {
      endpointIds: Array.isArray(endpointIds) ? endpointIds.map(String) : [],
    });
  }

  return res.json({ ok: true });
});

async function processarDisparoIntegracao({ integracaoId, tenantId, origem, destino, linkedid }) {
  const params = [Number(integracaoId)];
  let tenantClause = "";
  if (tenantId && Number.isSafeInteger(Number(tenantId)) && Number(tenantId) > 0) {
    tenantClause = "AND i.tenant_id = ?";
    params.push(Number(tenantId));
  }

  const [rows] = await db.execute(
    `SELECT
       i.id,
       i.tenant_id,
       i.provedor,
       i.ativo,
       o.remetente,
       o.credenciais_enc,
       o.template_nome,
       o.template_idioma,
       o.nome_empresa,
       b.mensagem_template,
       w.url,
       w.metodo,
       w.headers_enc,
       w.body_template
     FROM integracoes i
     LEFT JOIN integracao_whatsapp_oficial o ON o.integracao_id = i.id
     LEFT JOIN integracao_whatsapp_baileys b ON b.integracao_id = i.id
     LEFT JOIN integracao_webhook w ON w.integracao_id = i.id
     WHERE i.id = ? ${tenantClause}
     LIMIT 1`,
    params,
  );

  if (!rows.length || !rows[0].ativo) {
    return { enviado: false, motivo: "Integração inexistente ou inativa" };
  }

  const int = rows[0];
  const vars = {
    origem: String(origem).trim(),
    destino: String(destino || "").trim(),
    linkedid: String(linkedid || "").trim(),
    timestamp: new Date().toISOString(),
  };

  if (int.provedor === "baileys") {
    const texto = interpolarVariaveis(int.mensagem_template, vars);
    const resBaileys = await baileys.sendMessage(int.id, vars.origem, texto);
    console.log("[FALLBACK][BAILEYS][ENVIADO]", {
      tenantId: int.tenant_id,
      integracaoId: int.id,
      linkedid: vars.linkedid,
      origem: vars.origem,
      messageId: resBaileys.messageId,
    });
    return { enviado: true, provedor: "baileys", messageId: resBaileys.messageId };
  }

  if (int.provedor === "meta") {
    const credenciais = descriptografarCredenciais(int.credenciais_enc);
    const resultado = await enviarTemplateMeta({
      phoneNumberId: int.remetente,
      accessToken: credenciais.accessToken,
      destinatario: vars.origem,
      templateNome: int.template_nome,
      templateIdioma: int.template_idioma,
      parametros: [int.nome_empresa],
    });
    console.log("[FALLBACK][META][ENVIADO]", {
      tenantId: int.tenant_id,
      integracaoId: int.id,
      linkedid: vars.linkedid,
      origem: vars.origem,
      messageId: resultado.messageId,
    });
    return { enviado: true, provedor: "meta", messageId: resultado.messageId };
  }

  if (int.provedor === "webhook") {
    const headers = { "Content-Type": "application/json" };
    if (int.headers_enc) {
      const dec = descriptografarCredenciais(int.headers_enc);
      if (Array.isArray(dec?.headers)) {
        for (const h of dec.headers) {
          if (h.key) headers[h.key] = h.value;
        }
      }
    }

    const bodyStr = interpolarVariaveis(int.body_template, vars);
    const resp = await fetch(int.url, {
      method: int.metodo || "POST",
      headers,
      body: bodyStr,
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      throw new Error(`Webhook retornou HTTP ${resp.status}`);
    }

    console.log("[FALLBACK][WEBHOOK][DISPARADO]", {
      tenantId: int.tenant_id,
      integracaoId: int.id,
      linkedid: vars.linkedid,
      status: resp.status,
    });
    return { enviado: true, provedor: "webhook", status: resp.status };
  }

  return { enviado: false, motivo: `Provedor desconhecido: ${int.provedor}` };
}

// Nova rota chamada pelo fallback.agi.js
router.post("/api/internal/fallback-whatsapp", internalOnly, (req, res) => {
  const { tenantId, integracaoId, origem, destino, linkedid } = req.body || {};

  const id = Number(integracaoId);
  const orig = String(origem || "").trim();

  if (!Number.isSafeInteger(id) || id <= 0 || !orig) {
    return res.status(400).json({
      ok: false,
      error: "integracaoId e origem são obrigatórios",
    });
  }

  const dedupKey = linkedid ? `${tenantId || 0}:${id}:${linkedid}` : null;
  if (isDuplicateFallback(dedupKey)) {
    return res.status(200).json({ ok: true, deduplicated: true });
  }

  // Responde 202 imediatamente e processa o envio em background
  res.status(202).json({ ok: true, queued: true });

  processarDisparoIntegracao({
    integracaoId: id,
    tenantId,
    origem: orig,
    destino,
    linkedid,
  }).catch((erro) => {
    console.error("[FALLBACK][ERRO]", {
      integracaoId: id,
      linkedid,
      message: erro.message,
      status: erro.response?.status,
      providerError: erro.response?.data?.error?.code,
    });
  });
});

// Mantida por retrocompatibilidade (já migrada para a tabela integracoes)
router.post("/api/internal/web-hook-whatsapp", internalOnly, async (req, res) => {
  try {
    const { tenantId, callId, from, to } = req.body || {};
    const tenant = Number(tenantId);

    if (!Number.isSafeInteger(tenant) || tenant <= 0 || !callId || !from || !to) {
      return res.status(400).json({ ok: false, error: "Parâmetros inválidos" });
    }

    const [rotRows] = await db.execute(
      `SELECT integracao_id
       FROM roteamento
       WHERE numero = ? AND tenant_id = ? AND integracao_id IS NOT NULL
       LIMIT 1`,
      [String(to), tenant],
    );

    if (!rotRows.length) {
      return res.json({
        ok: true,
        enviado: false,
        motivo: "Nenhuma integração habilitada para este DID",
      });
    }

    const resultado = await processarDisparoIntegracao({
      integracaoId: rotRows[0].integracao_id,
      tenantId: tenant,
      origem: from,
      destino: to,
      linkedid: callId,
    });

    return res.json({ ok: true, ...resultado });
  } catch (erro) {
    console.error("[WHATSAPP][FALLBACK][ERRO]", {
      message: erro.message,
      status: erro.response?.status,
      providerError: erro.response?.data?.error?.code,
    });

    return res.status(500).json({
      ok: false,
      error: "Erro ao processar fallback WhatsApp",
    });
  }
});

router.post("/api/internal/mobile-push/test-call", internalOnly, async (req, res) => {
  try {
    const { tenantId, ramal, callId, caller, callerName, callerNumber } = req.body || {};

    if (
      !Number.isSafeInteger(Number(tenantId)) ||
      Number(tenantId) <= 0 ||
      !/^\d{1,20}$/.test(String(ramal || "")) ||
      !callId
    ) {
      return res.status(400).json({
        error: "Parâmetros inválidos",
      });
    }

    const results = await sendIncomingCallToRamal({
      pool: db,
      tenantId: Number(tenantId),
      ramal,
      callId,
      caller,
      callerName,
      callerNumber,
    });

    return res.json({ ok: true, results });
  } catch (err) {
    console.error("[FCM] Erro:", err);
    return res.status(500).json({
      error: "Falha no envio FCM",
    });
  }
});

router.post("/api/internal/conferencias/convidar", internalOnly, async (req, res) => {
  try {
    const { tenantId, conferenciaId, endpoint } = req.body || {};

    const tenant = Number(tenantId);
    const id = Number(conferenciaId);
    const destino = String(endpoint || "").trim();

    if (
      !Number.isSafeInteger(tenant) ||
      tenant <= 0 ||
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      !/^\d{1,20}(?:-(?:web|mobile))?$/.test(destino)
    ) {
      return res.status(400).json({
        ok: false,
        error: "Parâmetros inválidos",
      });
    }

    const [rows] = await db.execute(
      `SELECT
         id,
         tenant_id,
         nome,
         ramal,
         tipo,
         ativo,
         max_participantes,
         gravar,
         mixing_interval
       FROM conferencias
       WHERE id = ?
         AND tenant_id = ?
         AND tipo = 'INTERNA'
         AND ativo = 1
       LIMIT 1`,
      [id, tenant],
    );

    if (!rows.length) {
      return res.status(404).json({
        ok: false,
        error: "Conferência não encontrada",
      });
    }

    const conferencia = rows[0];

    const resultado = await conferenciaAmi.convidarRamal({
      tenantId: tenant,
      conferencia,
      endpoint: destino,
    });

    console.log("[CONFERENCIA][CONVITE]", {
      tenantId: tenant,
      conferenciaId: id,
      endpoint: destino,
      actionId: resultado.actionId,
    });

    return res.status(202).json({
      ok: true,
      ...resultado,
    });
  } catch (err) {
    console.error("[CONFERENCIA][ERRO]", err);

    return res.status(500).json({
      ok: false,
      error: "Falha ao solicitar convite",
    });
  }
});

require("./conferencia-internal.routes")(router, internalOnly);

module.exports = router;
