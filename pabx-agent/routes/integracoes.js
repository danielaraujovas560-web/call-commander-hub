const { prepareMutation, commitMutation } = require("../services/audit-transaction");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const baileys = require("../providers/baileys");
const { criptografarCredenciais, descriptografarCredenciais } = require("../utils/crypto.service");

function integerId(value) {
  if (value === null || value === undefined || value === "") return null;
  const numero = Number(value);
  return Number.isSafeInteger(numero) && numero > 0 ? numero : null;
}

function trim(value) {
  return typeof value === "string" ? value.trim() : "";
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function requestTenant(req) {
  if (req.authType !== "user" || !req.userId) throw httpError(403, "Acesso negado.");
  const tenantId = integerId(req.tenantId);
  if (!tenantId) throw httpError(401, "Tenant não identificado");
  return tenantId;
}

function fail(res, error) {
  const status =
    Number.isInteger(error.status) && error.status >= 400 && error.status < 600
      ? error.status
      : 500;

  if (status === 500) {
    console.error("[INTEGRACOES] Falha interna", error.code || "UNKNOWN");
  }

  return res.status(status).json({
    error: status === 500 ? "Erro interno ao processar integração" : error.message,
  });
}

function normalizeHeaders(rawHeaders) {
  if (!rawHeaders) return [];
  if (!Array.isArray(rawHeaders)) {
    throw httpError(400, "headers deve ser uma lista de { key, value }");
  }
  const list = [];
  for (const item of rawHeaders) {
    const key = trim(item?.key);
    const value = trim(item?.value);
    if (!key) continue;
    if (!/^[a-zA-Z0-9-_]{1,100}$/.test(key)) {
      throw httpError(400, `Nome de cabeçalho inválido: ${key}`);
    }
    if (value.length > 2048) {
      throw httpError(400, `Valor muito longo no cabeçalho ${key}`);
    }
    list.push({ key, value });
  }
  return list;
}

function normalize(body, create) {
  const provider = trim(body.provider || body.provedor).toLowerCase();
  const ativo = typeof body.ativo === "boolean" ? (body.ativo ? 1 : 0) : null;

  if (ativo === null) {
    throw httpError(400, "ativo deve ser booleano");
  }

  if (!["meta", "baileys", "webhook"].includes(provider)) {
    throw httpError(400, "Provedor inválido. Use: meta, baileys ou webhook");
  }

  const nomeBase = trim(body.nome);

  if (provider === "meta") {
    const remetente = trim(body.remetente);
    const waba_id = trim(body.waba_id);
    const template_nome = trim(body.template_nome);
    const template_idioma = trim(body.template_idioma) || "pt_BR";
    const nome_empresa = trim(body.nome_empresa);
    const token = trim(body.access_token);

    if (!/^\d{5,30}$/.test(remetente)) {
      throw httpError(400, "Informe um Phone Number ID numérico válido");
    }
    if (!/^\d{5,32}$/.test(waba_id)) {
      throw httpError(400, "WABA ID inválido");
    }
    if (!/^[a-zA-Z0-9_]{1,100}$/.test(template_nome)) {
      throw httpError(400, "Template inválido");
    }
    if (!/^[a-z]{2}_[A-Z]{2}$/.test(template_idioma)) {
      throw httpError(400, "Idioma inválido; exemplo: pt_BR");
    }
    if (!nome_empresa || nome_empresa.length > 120) {
      throw httpError(400, "Nome da empresa inválido");
    }
    if ((nomeBase || `Meta Oficial - ${nome_empresa}`).length > 100)
      throw httpError(400, "Nome da integração muito longo");
    if (create && !token) {
      throw httpError(400, "Token da Meta obrigatório para cadastrar");
    }
    if (token.length > 4096) {
      throw httpError(400, "Token muito longo");
    }

    return {
      nome: nomeBase || `Meta Oficial - ${nome_empresa}`,
      canal: "whatsapp",
      provedor: "meta",
      ativo,
      meta: {
        remetente,
        waba_id,
        template_nome,
        template_idioma,
        nome_empresa,
        token,
      },
    };
  }

  if (provider === "baileys") {
    const nome = nomeBase || "WhatsApp QR Code (Baileys)";
    if (nome.length > 100) {
      throw httpError(400, "Nome da integração muito longo");
    }
    const mensagem_template =
      trim(body.mensagem_template) ||
      "Olá! Tentamos contato por ligação há pouco, mas não conseguimos falar com você. Como podemos ajudar?";

    if (mensagem_template.length > 4096) {
      throw httpError(400, "Mensagem template muito longa");
    }

    return {
      nome,
      canal: "whatsapp",
      provedor: "baileys",
      ativo,
      baileys: {
        mensagem_template,
      },
    };
  }

  // provider === "webhook"
  const nome = nomeBase || "Webhook Personalizado";
  const url = trim(body.url);
  const metodo = trim(body.metodo || "POST").toUpperCase();
  const body_template =
    trim(body.body_template) ||
    JSON.stringify({ origem: "{{origem}}", destino: "{{destino}}", status: "{{dialstatus}}" });

  if (!url || !/^https?:\/\/.+/i.test(url)) {
    throw httpError(400, "Informe uma URL HTTP/HTTPS válida para o webhook");
  }
  if (!["POST", "PUT", "PATCH"].includes(metodo)) {
    throw httpError(400, "Método HTTP inválido (use POST, PUT ou PATCH)");
  }

  if (nome.length > 100 || url.length > 500 || body_template.length > 8192)
    throw httpError(400, "Confira o tamanho do nome, URL e corpo do webhook.");
  const headers = normalizeHeaders(body.headers);

  return {
    nome,
    canal: "webhook",
    provedor: "webhook",
    ativo,
    webhook: {
      url,
      metodo,
      headers,
      body_template,
    },
  };
}

function publicRow(row, dids = []) {
  let headers = [];
  if (row.headers_enc) {
    try {
      const dec = descriptografarCredenciais(row.headers_enc);
      if (Array.isArray(dec?.headers)) headers = dec.headers;
    } catch (_) {}
  }

  // Mescla estado em memória do Baileys caso esteja ativo no processo atual
  const memBaileys = row.provedor === "baileys" ? baileys.getSessionState(row.id) : null;

  return {
    id: Number(row.id),
    nome: row.nome,
    canal: row.canal,
    provider: row.provedor,
    provedor: row.provedor,
    ativo: Boolean(row.ativo),
    // Campos Meta Oficial
    remetente: row.remetente ?? null,
    waba_id: row.waba_id ?? null,
    template_nome: row.template_nome ?? null,
    template_idioma: row.template_idioma ?? null,
    nome_empresa: row.nome_empresa ?? null,
    credencial_configurada: Boolean(row.credencial_configurada),
    // Campos Baileys
    baileys_status: memBaileys?.status || row.baileys_status || "disconnected",
    numero_conectado: memBaileys?.numero || row.numero_conectado || null,
    nome_perfil: memBaileys?.nome || row.nome_perfil || null,
    mensagem_template: row.mensagem_template ?? null,
    // Campos Webhook
    url: row.url ?? null,
    metodo: row.metodo ?? "POST",
    headers,
    body_template: row.body_template ?? null,
    // Vínculos com DIDs
    dids,
    total_dids: dids.length,
  };
}

const selectIntegracoesSql = `
  SELECT
    i.id,
    i.nome,
    i.canal,
    i.provedor,
    i.ativo,
    o.remetente,
    o.waba_id,
    o.template_nome,
    o.template_idioma,
    o.nome_empresa,
    CASE
      WHEN o.credenciais_enc IS NOT NULL AND o.credenciais_enc <> '' THEN 1
      ELSE 0
    END AS credencial_configurada,
    b.status AS baileys_status,
    b.numero_conectado,
    b.nome_perfil,
    b.mensagem_template,
    w.url,
    w.metodo,
    w.headers_enc,
    w.body_template
  FROM integracoes i
  LEFT JOIN integracao_whatsapp_oficial o ON o.integracao_id = i.id
  LEFT JOIN integracao_whatsapp_baileys b ON b.integracao_id = i.id
  LEFT JOIN integracao_webhook w ON w.integracao_id = i.id
`;

async function fetchIntegracaoById(connOrPool, tenantId, id) {
  const [rows] = await connOrPool.query(
    `${selectIntegracoesSql}
     WHERE i.tenant_id = ? AND i.id = ?
     LIMIT 1`,
    [tenantId, id],
  );
  if (!rows.length) return null;

  const [roteamentos] = await connOrPool.query(
    `SELECT numero
     FROM roteamento
     WHERE tenant_id = ? AND integracao_id = ?
     ORDER BY numero ASC`,
    [tenantId, id],
  );

  return publicRow(
    rows[0],
    roteamentos.map((r) => String(r.numero)),
  );
}

router.get("/integracoes", async (req, res) => {
  try {
    const tenantId = requestTenant(req);

    const [rows] = await pool.query(
      `${selectIntegracoesSql}
       WHERE i.tenant_id = ?
       ORDER BY i.id ASC`,
      [tenantId],
    );

    const [roteamentos] = await pool.query(
      `SELECT integracao_id, numero
       FROM roteamento
       WHERE tenant_id = ? AND integracao_id IS NOT NULL
       ORDER BY numero ASC`,
      [tenantId],
    );

    const didMap = new Map();
    for (const r of roteamentos) {
      const id = Number(r.integracao_id);
      const list = didMap.get(id) || [];
      list.push(String(r.numero));
      didMap.set(id, list);
    }

    const integracoes = rows.map((row) => publicRow(row, didMap.get(Number(row.id)) || []));
    return res.json({ integracoes });
  } catch (error) {
    return fail(res, error);
  }
});

router.get("/integracoes/:id/template", async (req, res) => {
  try {
    const tenantId = requestTenant(req);
    const id = integerId(req.params.id);
    if (!id) throw httpError(400, "ID da integração inválido");

    const [rows] = await pool.query(
      `SELECT
         i.id,
         o.waba_id,
         o.template_nome,
         o.template_idioma,
         o.nome_empresa,
         o.credenciais_enc
       FROM integracoes i
       INNER JOIN integracao_whatsapp_oficial o ON o.integracao_id = i.id
       WHERE i.id = ? AND i.tenant_id = ? AND i.provedor = 'meta'
       LIMIT 1`,
      [id, tenantId],
    );

    if (!rows.length) {
      throw httpError(404, "Integração Meta não encontrada neste tenant");
    }

    const integracao = rows[0];
    const wabaId = String(integracao.waba_id ?? "").trim();
    const templateNome = String(integracao.template_nome ?? "").trim();
    const templateIdioma = String(integracao.template_idioma ?? "").trim();

    if (!/^\d{5,32}$/.test(wabaId)) {
      throw httpError(422, "WABA ID não configurado ou inválido nesta integração");
    }
    if (!templateNome || !templateIdioma) {
      throw httpError(422, "Nome ou idioma do template não configurado");
    }
    if (!integracao.credenciais_enc) {
      throw httpError(422, "Token da Meta não configurado");
    }

    const credenciais = descriptografarCredenciais(integracao.credenciais_enc);
    const accessToken = credenciais.accessToken;

    if (typeof accessToken !== "string" || !accessToken.trim()) {
      throw httpError(422, "Credencial de acesso da Meta inválida");
    }

    const versao = process.env.META_GRAPH_VERSION || "v25.0";
    if (!/^v\d+\.\d+$/.test(versao)) {
      throw httpError(500, "Versão da Graph API inválida");
    }

    const url = new URL(`https://graph.facebook.com/${versao}/${wabaId}/message_templates`);
    url.searchParams.set("name", templateNome);
    url.searchParams.set("fields", "id,name,language,status,category,components");
    url.searchParams.set("limit", "100");

    const respostaMeta = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken.trim()}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15000),
    });

    const respostaJson = await respostaMeta.json().catch(() => null);

    if (!respostaMeta.ok) {
      console.error("[WHATSAPP][TEMPLATE][META]", {
        status: respostaMeta.status,
        code: respostaJson?.error?.code,
        subcode: respostaJson?.error?.error_subcode,
      });

      if (
        respostaMeta.status === 401 ||
        respostaMeta.status === 403 ||
        respostaJson?.error?.code === 190
      ) {
        throw httpError(502, "A Meta recusou o token ou suas permissões");
      }
      throw httpError(502, "Não foi possível consultar o template na Meta");
    }

    const templates = Array.isArray(respostaJson?.data) ? respostaJson.data : [];
    const template = templates.find(
      (item) => item.name === templateNome && item.language === templateIdioma,
    );

    if (!template) {
      throw httpError(404, `Template ${templateNome} (${templateIdioma}) não encontrado na Meta`);
    }

    const components = Array.isArray(template.components)
      ? template.components.map((component) => ({
          type: component.type,
          format: component.format ?? null,
          text: component.text ?? null,
          buttons: Array.isArray(component.buttons)
            ? component.buttons.map((button) => ({
                type: button.type,
                text: button.text ?? null,
              }))
            : [],
        }))
      : [];

    return res.json({
      template: {
        id: String(template.id),
        name: template.name,
        language: template.language,
        status: template.status,
        category: template.category,
        components,
      },
      integracao: {
        id: Number(integracao.id),
        nome_empresa: integracao.nome_empresa,
      },
    });
  } catch (error) {
    if (error?.name === "TimeoutError") {
      return res.status(504).json({ error: "Tempo limite excedido ao consultar a Meta" });
    }
    return fail(res, error);
  }
});

async function closeAfterCommit(id) {
  let timer;
  try {
    await Promise.race([
      baileys.stopSession(id),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("timeout")), 5000);
      }),
    ]);
    return {};
  } catch {
    console.warn("[INTEGRACOES] Encerramento local do Baileys não confirmado.");
    return { cleanupPending: true };
  } finally {
    clearTimeout(timer);
  }
}

router.post("/integracoes", async (req, res) => {
  let conn;
  try {
    const tenantId = requestTenant(req);
    const v = normalize(req.body || {}, true);

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [result] = await conn.query(
      `INSERT INTO integracoes (tenant_id, nome, canal, provedor, ativo)
       VALUES (?, ?, ?, ?, ?)`,
      [tenantId, v.nome, v.canal, v.provedor, v.ativo],
    );

    const integracaoId = result.insertId;
    const mutation = await prepareMutation(conn, req, "integrations.create", integracaoId, {
      operation: "create",
    });

    if (v.provedor === "meta") {
      const credenciaisEnc = criptografarCredenciais({ accessToken: v.meta.token });
      await conn.query(
        `INSERT INTO integracao_whatsapp_oficial (
           integracao_id, provider_oficial, remetente, credenciais_enc,
           waba_id, template_nome, template_idioma, nome_empresa
         ) VALUES (?, 'meta', ?, ?, ?, ?, ?, ?)`,
        [
          integracaoId,
          v.meta.remetente,
          credenciaisEnc,
          v.meta.waba_id,
          v.meta.template_nome,
          v.meta.template_idioma,
          v.meta.nome_empresa,
        ],
      );
    } else if (v.provedor === "baileys") {
      await conn.query(
        `INSERT INTO integracao_whatsapp_baileys (integracao_id, status, mensagem_template)
         VALUES (?, 'disconnected', ?)`,
        [integracaoId, v.baileys.mensagem_template],
      );
    } else if (v.provedor === "webhook") {
      const headersEnc = v.webhook.headers.length
        ? criptografarCredenciais({ headers: v.webhook.headers })
        : null;
      await conn.query(
        `INSERT INTO integracao_webhook (integracao_id, url, metodo, headers_enc, body_template)
         VALUES (?, ?, ?, ?, ?)`,
        [integracaoId, v.webhook.url, v.webhook.metodo, headersEnc, v.webhook.body_template],
      );
    }

    const integracao = await fetchIntegracaoById(conn, tenantId, integracaoId);
    if (!integracao) throw httpError(409, "Cadastro não confirmado.");
    await commitMutation(conn, req, res, mutation, { status: 201 });
    return res.status(201).json({ integracao });
  } catch (error) {
    if (conn) await conn.rollback().catch(() => {});
    return fail(res, error);
  } finally {
    if (conn) conn.release();
  }
});

router.put("/integracoes/:id", async (req, res) => {
  let conn;
  try {
    const tenantId = requestTenant(req);
    const id = integerId(req.params.id);
    if (!id) throw httpError(400, "ID inválido");

    const v = normalize(req.body || {}, false);

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const mutation = await prepareMutation(conn, req, "integrations.update", id);
    const provedorAnterior = mutation.before.provedor;
    const disconnect = provedorAnterior === "baileys" && v.provedor !== "baileys";
    if (v.provedor === "meta" && !v.meta.token && provedorAnterior !== "meta")
      throw httpError(400, "Informe o token ao mudar para Meta.");
    if (provedorAnterior !== v.provedor) {
      if (provedorAnterior === "baileys") {
        await conn.query(`DELETE FROM integracao_whatsapp_baileys WHERE integracao_id = ?`, [id]);
      } else if (provedorAnterior === "meta" || provedorAnterior === "twilio") {
        await conn.query(`DELETE FROM integracao_whatsapp_oficial WHERE integracao_id = ?`, [id]);
      } else if (provedorAnterior === "webhook") {
        await conn.query(`DELETE FROM integracao_webhook WHERE integracao_id = ?`, [id]);
      }
    }

    await conn.query(
      `UPDATE integracoes
       SET nome = ?, canal = ?, provedor = ?, ativo = ?
       WHERE id = ? AND tenant_id = ?`,
      [v.nome, v.canal, v.provedor, v.ativo, id, tenantId],
    );

    if (v.provedor === "meta") {
      const credenciaisEnc = v.meta.token
        ? criptografarCredenciais({ accessToken: v.meta.token })
        : null;

      await conn.query(
        `INSERT INTO integracao_whatsapp_oficial (
           integracao_id, provider_oficial, remetente, credenciais_enc,
           waba_id, template_nome, template_idioma, nome_empresa
         ) VALUES (?, 'meta', ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           remetente = VALUES(remetente),
           waba_id = VALUES(waba_id),
           template_nome = VALUES(template_nome),
           template_idioma = VALUES(template_idioma),
           nome_empresa = VALUES(nome_empresa),
           credenciais_enc = COALESCE(NULLIF(VALUES(credenciais_enc), ''), credenciais_enc)`,
        [
          id,
          v.meta.remetente,
          credenciaisEnc || "",
          v.meta.waba_id,
          v.meta.template_nome,
          v.meta.template_idioma,
          v.meta.nome_empresa,
        ],
      );
    } else if (v.provedor === "baileys") {
      await conn.query(
        `INSERT INTO integracao_whatsapp_baileys (integracao_id, status, mensagem_template)
         VALUES (?, 'disconnected', ?)
         ON DUPLICATE KEY UPDATE
           mensagem_template = VALUES(mensagem_template)`,
        [id, v.baileys.mensagem_template],
      );
    } else if (v.provedor === "webhook") {
      // AES-GCM uses a fresh IV. Keep the ciphertext for unchanged headers.
      let headersEnc = null;
      if (provedorAnterior === "webhook") {
        const [[previous]] = await conn.query(
          "SELECT headers_enc FROM integracao_webhook WHERE integracao_id=? FOR UPDATE",
          [id],
        );
        if (!Object.hasOwn(req.body, "headers")) headersEnc = previous.headers_enc;
        else if (previous.headers_enc && v.webhook.headers.length) {
          const old = descriptografarCredenciais(previous.headers_enc);
          if (JSON.stringify(old.headers) === JSON.stringify(v.webhook.headers))
            headersEnc = previous.headers_enc;
        }
      }
      if (!headersEnc && v.webhook.headers.length)
        headersEnc = criptografarCredenciais({ headers: v.webhook.headers });

      await conn.query(
        `INSERT INTO integracao_webhook (integracao_id, url, metodo, headers_enc, body_template)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           url = VALUES(url),
           metodo = VALUES(metodo),
           headers_enc = VALUES(headers_enc),
           body_template = VALUES(body_template)`,
        [id, v.webhook.url, v.webhook.metodo, headersEnc, v.webhook.body_template],
      );
    }

    const integracao = await fetchIntegracaoById(conn, tenantId, id);
    if (!integracao) throw httpError(409, "Alteração não confirmada.");
    if (v.provedor === "meta" && !integracao.credencial_configurada)
      throw httpError(400, "Informe o token da Meta para recuperar a credencial ausente.");
    await commitMutation(conn, req, res, mutation);
    conn.release();
    conn = null;
    return res.json({ integracao, ...(disconnect ? await closeAfterCommit(id) : {}) });
  } catch (error) {
    if (conn) await conn.rollback().catch(() => {});
    return fail(res, error);
  } finally {
    if (conn) conn.release();
  }
});

router.delete("/integracoes/:id", async (req, res) => {
  let conn;
  try {
    const tenantId = requestTenant(req);
    const id = integerId(req.params.id);
    if (!id) throw httpError(400, "ID inválido");

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const mutation = await prepareMutation(conn, req, "integrations.delete", id, {
      operation: "delete",
    });
    // SET NULL would affect every referencing DID, even an inconsistent legacy link.
    const [vinculos] = await conn.query(
      "SELECT 1 FROM roteamento WHERE integracao_id=? LIMIT 1 FOR UPDATE",
      [id],
    );
    if (vinculos.length)
      throw httpError(409, "Integração vinculada a DIDs. Desvincule os números antes de excluir.");

    // ON DELETE CASCADE remove automaticamente da tabela especializada
    await conn.query(`DELETE FROM integracoes WHERE id = ? AND tenant_id = ?`, [id, tenantId]);

    await commitMutation(conn, req, res, mutation);
    conn.release();
    conn = null;
    const cleanup = mutation.before.provedor === "baileys" ? await closeAfterCommit(id) : {};
    return res.json({ ok: true, ...cleanup });
  } catch (error) {
    if (conn) await conn.rollback().catch(() => {});
    return fail(res, error);
  } finally {
    if (conn) conn.release();
  }
});

// ============================================================
// Rotas de Pareamento e Teste Baileys (QR Code)
// ============================================================

async function assertBaileysTenant(req) {
  const tenantId = requestTenant(req);
  const id = integerId(req.params.id);
  if (!id) throw httpError(400, "ID da integração inválido");

  const [rows] = await pool.query(
    `SELECT id FROM integracoes WHERE id = ? AND tenant_id = ? AND provedor = 'baileys' LIMIT 1`,
    [id, tenantId],
  );
  if (!rows.length) {
    throw httpError(404, "Integração Baileys não encontrada neste tenant");
  }
  return { tenantId, id };
}

router.post("/integracoes/:id/baileys/conectar", async (req, res) => {
  try {
    const { tenantId, id } = await assertBaileysTenant(req);
    const state = await baileys.startSession(id, tenantId);
    return res.json(state);
  } catch (error) {
    return fail(res, error);
  }
});

router.get("/integracoes/:id/baileys/status", async (req, res) => {
  try {
    const { id } = await assertBaileysTenant(req);
    return res.json(baileys.getSessionState(id));
  } catch (error) {
    return fail(res, error);
  }
});

router.post("/integracoes/:id/baileys/desconectar", async (req, res) => {
  try {
    const { id } = await assertBaileysTenant(req);
    const state = await baileys.stopSession(id);
    return res.json(state);
  } catch (error) {
    return fail(res, error);
  }
});

router.post("/integracoes/:id/baileys/testar", async (req, res) => {
  try {
    const { id } = await assertBaileysTenant(req);
    const telefone = trim(req.body?.telefone);
    const mensagem = trim(req.body?.mensagem) || "Teste de conexão Baileys - Call Commander Hub";

    if (!telefone) {
      throw httpError(400, "Informe o telefone de destino para o teste");
    }

    const result = await baileys.sendMessage(id, telefone, mensagem);
    return res.json(result);
  } catch (error) {
    return fail(res, error);
  }
});

module.exports = router;
