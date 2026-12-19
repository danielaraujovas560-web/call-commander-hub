// Fixed projections: never persist raw credentials, request bodies or arbitrary columns.
const specs = {
  extensions: {
    table: "ramais",
    id: "endpoint_id",
    fields:
      "endpoint_id nome ramal tronco ddd callerid fixo movel ddi especial cng gravacao limite_simultaneas transbordo transbordo_tronco pesquisa pesquisa_id transbordo_entrada transbordo_destino",
    secret: "senha",
  },
  trunks: {
    table: "troncos",
    id: "tronco_pjsip",
    fields: "tronco_pjsip nome techprefix tipo registrar ip porta roteamento_simplificado",
    secret: "login senha",
  },
  queues: {
    table: "filas",
    id: "name",
    fields:
      "name display_name fila_timeout gravacao ativo pesquisa pesquisa_id transbordo_entrada transbordo_destino",
    secret: "description",
    extra: [
      {
        table: "queues",
        id: "name",
        fields:
          "strategy timeout retry ringinuse musiconhold persistentmembers wrapuptime maxlen servicelevel joinempty leavewhenempty announce announce_frequency announce_holdtime weight timeoutrestart periodic_announce periodic_announce_frequency random_periodic_announce autopause autopausebusy autopauseunavail setinterfacevar setqueuevar setqueueentryvar memberdelay reportholdtime",
      },
    ],
  },
  queue_members: {
    table: "filas_agentes",
    id: "id",
    fields: "id queue interface state_interface penalty membername ramal ativo",
  },
  ivrs: {
    table: "uras",
    id: "ura_identifier",
    fields:
      "ura_identifier nome tipo ia_id audio max_digits tentativas timeout destino_max_tentativa destino_timeout ativo",
    secret: "saudacao_ia",
  },
  ivr_options: {
    table: "ura_opcoes",
    id: "id",
    fields: "id ura_identifier chave tipo_destino destino",
    secret: "descricao",
    join: " INNER JOIN uras u ON u.ura_identifier=t.ura_identifier",
    scope: "u.tenant_id",
    parent: "ura_identifier",
  },
  routing: {
    table: "roteamento",
    id: "numero",
    fields: "numero integracao_id tipo_destino destino",
    secret: "descricao",
  },
  rules: {
    table: "regras_troncos",
    id: "id",
    fields:
      "id tronco_identifier nome tipo tipo_ligacao codigo_csp expressao expressao_transformada prioridade",
  },
  schedule: {
    table: "regra_horario",
    id: "regra_identifier",
    fields:
      "regra_identifier nome dias hora_inicial hora_final acao_dentro destino_dentro acao_fora destino_fora ativo",
  },
  extension_schedule: {
    table: "regra_horario_ramais",
    id: "regra",
    fields: "regra nome dias hora_inicial hora_final",
  },
  conferences: {
    table: "conferencias",
    id: "id",
    fields: "id nome ramal tipo max_participantes gravar mixing_interval permitir_video ativo",
  },
  ai: {
    table: "ia",
    id: "id",
    fields:
      "id nome ia_model_id_logica ia_voice_id confianca_minima tempo_maximo silencio_apos_fala ativa",
  },
  voices: { table: "ia_voices", id: "id", fields: "id nome voice_id ia_model_id" },
  surveys: {
    table: "pesquisa_satisfacao",
    id: "id",
    fields: "id nome_pesquisa quantidade_op ativo",
  },
  integrations: { table: "integracoes", id: "id", fields: "id nome canal provedor ativo" },
  audio: {
    table: "audios",
    id: "audio_identifier",
    fields: "audio_identifier moh_name display_name tipo",
  },
  tenant_blacklist: {
    table: "blacklist",
    id: "destino",
    fields: "destino regra tipo ativo data_hora_desbloqueio",
    secret: "motivo",
    composite: true,
  },
  clients: {
    table: "clientes",
    id: "id",
    global: true,
    fields: "id tenant_id razao_social ativo quantidade_ramais quantidade_filas quantidade_uras",
    secret: "cnpj email login",
  },
  firewall: {
    table: "firewall_ips",
    id: "id",
    global: true,
    fields: "id ip tipo origem ativo expires_at",
    secret: "motivo",
  },
  tenants: { table: "tenants", id: "id", global: true, fields: "id nome" },
  users: {
    table: "profiles",
    id: "id",
    global: true,
    fields: "id nome",
    secret: "email senha_hash",
    role: true,
  },
};
const words = (s) => (s ? s.split(" ") : []);
const configFields = [
  "monitorEnabled",
  "notificationsEnabled",
  "minSeverity",
  "events.opened",
  "events.severity",
  "events.resolved",
  "webhook.enabled",
  "webhook.url",
  "webhook.method",
  "webhook.headers",
  "webhook.template",
  "telegram.enabled",
  "telegram.token",
  "telegram.chats",
  "baileys.enabled",
  "baileys.phones",
];
const { auditKeys: alertPolicyFields } = require("./diagnostics/alert-policy");
const allowed = new Set([
  ...alertPolicyFields,
  "perguntas",
  "vinculos",
  "configuracao_provedor",
  "membros",
  "quantidade_membros",
  ...configFields,
  ...Object.values(specs).flatMap((s) => [
    ...words(s.fields),
    ...words(s.secret),
    ...(s.role ? ["role"] : []),
    ...(s.extra || []).flatMap((e) => words(e.fields)),
  ]),
]);
const protectedFields = new Set([
  "perguntas",
  "vinculos",
  "configuracao_provedor",
  "membros",
  ...Object.values(specs).flatMap((s) => words(s.secret)),
  "webhook.url",
  "webhook.headers",
  "webhook.template",
  "telegram.token",
  "telegram.chats",
  "baileys.phones",
]);
const idOK = (v) => typeof v === "string" && /^[A-Za-z0-9_.:+-]{1,128}$/.test(v);
const quote = (k) => "\x60" + k + "\x60";
function specFor(action) {
  const [g, op] = action.split(".");
  return ["create", "update", "delete", "role", "limits"].includes(op) ? specs[g] || null : null;
}
function value(v) {
  if (v === null || v === undefined) return null;
  if (
    typeof v === "boolean" ||
    (typeof v === "number" && Number.isFinite(v)) ||
    typeof v === "string"
  )
    return v;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "bigint") return String(v);
}
function redact(v) {
  return (
    typeof v === "string" &&
    (v.length > 512 ||
      /bearer\s+\S+|(?:password|senha|token|api[_ -]?key|secret)\s*[:=]|https?:\/\/[^\s]*[?@]|(?:sk|ghp|github_pat|xoxb)-?[A-Za-z0-9_-]{16,}/i.test(
        v,
      ))
  );
}
function compare(before, after, { mode = "observed", operation = "update" } = {}) {
  if (
    (operation === "update" && (!before || !after)) ||
    (operation === "create" && (!after || before)) ||
    (operation === "delete" && (!before || after))
  )
    return null;
  const fields = [];
  for (const key of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    if (
      !allowed.has(key) ||
      (before && !Object.hasOwn(before, key)) ||
      (after && !Object.hasOwn(after, key))
    )
      continue;
    const a = value(before?.[key]),
      b = value(after?.[key]);
    if (a === undefined || b === undefined) continue;
    const masked = protectedFields.has(key) || redact(a) || redact(b);
    fields.push({
      key,
      before: masked ? null : a,
      after: masked ? null : b,
      state:
        operation === "create"
          ? "added"
          : operation === "delete"
            ? "removed"
            : Object.is(a, b)
              ? "unchanged"
              : "changed",
      protected: masked,
    });
  }
  return fields.length ? { mode, fields } : null;
}
function cleanFieldChanges(changes) {
  if (
    !changes ||
    !["observed", "configuration", "transactional"].includes(changes.mode) ||
    !Array.isArray(changes.fields)
  )
    return null;
  const fields = [],
    seen = new Set();
  for (const f of changes.fields.slice(0, 100)) {
    if (
      !f ||
      !allowed.has(f.key) ||
      seen.has(f.key) ||
      !["added", "removed", "changed", "unchanged"].includes(f.state)
    )
      continue;
    const a = value(f.before),
      b = value(f.after);
    if (a === undefined || b === undefined) continue;
    const masked = protectedFields.has(f.key) || f.protected === true || redact(a) || redact(b);
    fields.push({
      key: f.key,
      before: masked ? null : a,
      after: masked ? null : b,
      state: f.state,
      protected: masked,
    });
    seen.add(f.key);
  }
  return fields.length ? { mode: changes.mode, fields } : null;
}
function projection(s) {
  return [
    ...words(s.fields).map((k) => "t." + quote(k) + " AS " + quote(k)),
    ...words(s.secret).map((k) => "SHA2(CAST(t." + quote(k) + " AS CHAR),256) AS " + quote(k)),
    ...(s.role
      ? ["(SELECT role FROM user_roles WHERE user_id=t.id ORDER BY role LIMIT 1) AS role"]
      : []),
  ].join(",");
}
async function readRow(pool, s, id, tenant, context = {}) {
  if (!idOK(id) || (!s.global && (!Number.isSafeInteger(tenant) || tenant <= 0))) return undefined;
  const params = [id],
    where = ["t." + quote(s.id) + "=?"];
  if (!s.global) {
    where.push((s.scope || "t.tenant_id") + "=?");
    params.push(["filas_agentes", "filas", "queues"].includes(s.table) ? String(tenant) : tenant);
  }
  if (s.parent) {
    if (!idOK(context.parent)) return undefined;
    where.push("t." + quote(s.parent) + "=?");
    params.push(context.parent);
  }
  if (s.composite) {
    if (!idOK(context.regra) || !idOK(context.tipo)) return undefined;
    where.push("t.regra=?", "t.tipo=?");
    params.push(context.regra, context.tipo);
  }
  const [rows] = await pool.query(
    {
      sql:
        "SELECT " +
        projection(s) +
        " FROM " +
        quote(s.table) +
        " t" +
        (s.join || "") +
        " WHERE " +
        where.join(" AND ") +
        " LIMIT 2" +
        (context.lock ? " FOR UPDATE" : ""),
      timeout: 1500,
    },
    params,
  );
  if (rows.length > 1) return undefined;
  if (!rows.length) return null;
  const result = { ...rows[0] };
  if (s === specs.surveys && context.lock) {
    const [questions] = await pool.query(
      {
        sql: "SELECT id, ordem, audio, max_digit FROM pesquisa_perguntas WHERE id_pesquisa=? ORDER BY ordem,id FOR UPDATE",
        timeout: 2500,
      },
      [result.id],
    );
    result.perguntas = JSON.stringify(questions.map((q) => [q.id, q.ordem, q.audio, q.max_digit]));
    if (context.expectedQuestions && result.perguntas !== context.expectedQuestions)
      throw Object.assign(Error("Não foi possível confirmar as perguntas."), { status: 409 });
  }
  if (s === specs.users && context.lock) {
    const [links] = await pool.query(
      {
        sql: "SELECT tenant_id, is_default, label FROM tenants_link WHERE user_id=? ORDER BY tenant_id FOR UPDATE",
        timeout: 1500,
      },
      [result.id],
    );
    result.vinculos = JSON.stringify(
      links.map((link) => [link.tenant_id, link.is_default, link.label]),
    );
  }
  if (s === specs.integrations && context.lock) {
    // Never select raw templates, URLs, headers or credentials into an audit snapshot.
    const provider = {
      meta: [
        "integracao_whatsapp_oficial",
        "provider_oficial,remetente,credenciais_enc,waba_id,template_nome,template_idioma,nome_empresa",
      ],
      twilio: [
        "integracao_whatsapp_oficial",
        "provider_oficial,remetente,credenciais_enc,waba_id,template_nome,template_idioma,nome_empresa",
      ],
      baileys: ["integracao_whatsapp_baileys", "mensagem_template"],
      webhook: ["integracao_webhook", "url,metodo,headers_enc,body_template,timeout_ms"],
    }[result.provedor];
    if (!provider) throw Error("Provedor desconhecido");
    const [table, columns] = provider;
    const [details] = await pool.query(
      {
        sql: `SELECT SHA2(JSON_ARRAY(${columns}),256) AS digest FROM ${table} WHERE integracao_id=? FOR UPDATE`,
        timeout: 1500,
      },
      [result.id],
    );
    if (details.length !== 1 || !details[0].digest)
      throw Error("Projeção de integração incompleta");
    result.configuracao_provedor = details[0].digest;
  }
  if (s === specs.extension_schedule && context.lock) {
    const [members] = await pool.query(
      {
        sql: "SELECT ramal FROM ramais_grupo_horario WHERE tenant_id=? AND regra=? FOR UPDATE",
        timeout: 1500,
      },
      [tenant, result.regra],
    );
    // Compare the complete sorted set in memory. Only count and change state are persisted.
    result.quantidade_membros = members.length;
    result.membros = JSON.stringify(members.map((row) => row.ramal).sort());
    if (context.expectedMembers !== undefined && result.membros !== context.expectedMembers)
      throw Object.assign(new Error("Não foi possível confirmar os membros."), { status: 409 });
  }
  for (const e of s.extra || []) {
    try {
      const extra = await readRow(pool, e, id, tenant, context);
      if (extra) Object.assign(result, extra);
      else if (context.lock) throw Error("Projeção complementar indisponível");
    } catch (err) {
      if (context.lock) throw err;
      return undefined;
    }
  }
  return result;
}
function createCapture(pool, { maxPending = 16, timeout = 1800 } = {}) {
  let pending = 0;
  async function read(spec, id, tenant, context) {
    if (!pool || pending >= maxPending) return undefined;
    pending++;
    const work = Promise.resolve()
      .then(() => readRow(pool, spec, id, tenant, context))
      .catch(() => undefined)
      .finally(() => pending--);
    let timer;
    try {
      return await Promise.race([
        work,
        new Promise((r) => {
          timer = setTimeout(() => r(undefined), timeout);
          timer.unref?.();
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  return { read };
}
function notificationDiff(before, after) {
  const flatten = (c) =>
    Object.fromEntries(
      configFields
        .map((k) => [k, k.split(".").reduce((v, p) => v?.[p], c)])
        .map(([k, v]) => [k, protectedFields.has(k) && v != null ? JSON.stringify(v) : v]),
    );
  return compare(flatten(before), flatten(after), { mode: "configuration" });
}
module.exports = { specFor, createCapture, readRow, compare, cleanFieldChanges, notificationDiff };
