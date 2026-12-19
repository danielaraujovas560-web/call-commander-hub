import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveTenantId } from "./tenant.server";
import { authenticatedAgentFetch } from "./agent.server";

export type IntegracaoProvider = "meta" | "baileys" | "webhook";

export interface WebhookHeaderItem {
  key: string;
  value: string;
}

export interface IntegracoesItem {
  id: number;
  nome: string;
  canal: "whatsapp" | "webhook";
  provider: IntegracaoProvider;
  provedor: IntegracaoProvider;
  ativo: boolean;
  // Meta Oficial
  remetente: string | null;
  waba_id: string | null;
  template_nome: string | null;
  template_idioma: string | null;
  nome_empresa: string | null;
  credencial_configurada: boolean;
  // Baileys
  baileys_status: "disconnected" | "connecting" | "qr_ready" | "connected";
  numero_conectado: string | null;
  nome_perfil: string | null;
  mensagem_template: string | null;
  // Webhook
  url: string | null;
  metodo: "POST" | "PUT" | "PATCH";
  headers: WebhookHeaderItem[];
  body_template: string | null;
  // DIDs vinculados
  dids: string[];
  total_dids: number;
}

export interface TemplateMeta {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  components: Array<{
    type: string;
    format: string | null;
    text: string | null;
    buttons: Array<{
      type: string;
      text: string | null;
    }>;
  }>;
}

export interface TemplateIntegracaoResponse {
  template: TemplateMeta;
  integracao: {
    id: number;
    nome_empresa: string;
  };
}

export interface BaileysStatus {
  status: "disconnected" | "connecting" | "qr_ready" | "connected";
  qrBase64: string | null;
  numero: string | null;
  nome: string | null;
}

const tenantSchema = z.object({ tenant_id: z.number().int().positive().optional() });
const idSchema = tenantSchema.extend({ id: z.number().int().positive() });

const metaBaseSchema = z.object({
  provider: z.literal("meta"),
  nome: z.string().trim().max(100).optional(),
  remetente: z
    .string()
    .trim()
    .regex(/^\d{5,30}$/, "Phone Number ID deve conter apenas números"),
  waba_id: z.string().regex(/^\d{5,32}$/, "WABA ID inválido"),
  template_nome: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_]{1,100}$/, "Template inválido"),
  template_idioma: z
    .string()
    .trim()
    .regex(/^[a-z]{2}_[A-Z]{2}$/, "Idioma inválido (ex: pt_BR)"),
  nome_empresa: z.string().trim().min(1).max(120),
  ativo: z.boolean(),
});

const baileysBaseSchema = z.object({
  provider: z.literal("baileys"),
  nome: z.string().trim().min(1, "Informe um nome para a integração").max(100),
  mensagem_template: z.string().trim().min(1, "Informe a mensagem de fallback").max(4096),
  ativo: z.boolean(),
});

const webhookBaseSchema = z.object({
  provider: z.literal("webhook"),
  nome: z.string().trim().min(1, "Informe um nome para a integração").max(100),
  url: z.string().trim().url("Informe uma URL válida (http:// ou https://)").max(500),
  metodo: z.enum(["POST", "PUT", "PATCH"]).default("POST"),
  headers: z
    .array(
      z.object({
        key: z.string().trim().max(100),
        value: z.string().trim().max(2048),
      }),
    )
    .default([]),
  body_template: z.string().trim().min(1, "Informe o corpo JSON do webhook").max(8192),
  ativo: z.boolean(),
});

const createPayloadSchema = z.discriminatedUnion("provider", [
  metaBaseSchema.extend({ access_token: z.string().trim().min(1).max(4096) }),
  baileysBaseSchema,
  webhookBaseSchema,
]);

const updatePayloadSchema = z.discriminatedUnion("provider", [
  metaBaseSchema.extend({ access_token: z.string().trim().max(4096).optional() }),
  baileysBaseSchema,
  webhookBaseSchema.extend({ headers: webhookBaseSchema.shape.headers.optional() }),
]);

const createSchema = tenantSchema.and(createPayloadSchema);
const updateSchema = idSchema.and(updatePayloadSchema);

export const getIntegracaoTemplate = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((data: unknown) =>
    z
      .object({
        tenant_id: z.number().int().positive().optional(),
        id: z.number().int().positive(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return authenticatedAgentFetch<TemplateIntegracaoResponse>(
      context,
      `/integracoes/${data.id}/template`,
      { tenantId },
    );
  });

export const listIntegracoes = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((d: unknown) => tenantSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    const res = await authenticatedAgentFetch<{ integracoes: IntegracoesItem[] }>(
      context,
      "/integracoes",
      { tenantId },
    );
    return { integracoes: res.integracoes ?? [] };
  });

export const createIntegracao = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => createSchema.parse(d))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    const { tenant_id: _ignored, ...body } = data;
    return authenticatedAgentFetch<{ integracao: IntegracoesItem; cleanupPending?: boolean }>(
      context,
      "/integracoes",
      {
        tenantId,
        method: "POST",
        body,
      },
    );
  });

export const updateIntegracao = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => updateSchema.parse(d))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    const { id, tenant_id: _ignored, ...body } = data;
    return authenticatedAgentFetch<{ integracao: IntegracoesItem; cleanupPending?: boolean }>(
      context,
      `/integracoes/${id}`,
      {
        tenantId,
        method: "PUT",
        body,
      },
    );
  });

export const deleteIntegracao = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return authenticatedAgentFetch<{ ok: boolean; cleanupPending?: boolean }>(
      context,
      `/integracoes/${data.id}`,
      {
        tenantId,
        method: "DELETE",
      },
    );
  });

// ============================================================
// Server Functions do Baileys (QR Code + Pareamento + Teste)
// ============================================================

export const conectarBaileysFn = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return authenticatedAgentFetch<BaileysStatus>(
      context,
      `/integracoes/${data.id}/baileys/conectar`,
      { tenantId, method: "POST" },
    );
  });

export const statusBaileysFn = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return authenticatedAgentFetch<BaileysStatus>(
      context,
      `/integracoes/${data.id}/baileys/status`,
      { tenantId },
    );
  });

export const desconectarBaileysFn = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => idSchema.parse(d))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return authenticatedAgentFetch<BaileysStatus>(
      context,
      `/integracoes/${data.id}/baileys/desconectar`,
      { tenantId, method: "POST" },
    );
  });

export const testarBaileysFn = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) =>
    idSchema
      .extend({
        telefone: z.string().trim().min(8, "Informe um número válido"),
        mensagem: z.string().trim().max(4096).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return authenticatedAgentFetch<{ success: boolean; messageId?: string; jid?: string }>(
      context,
      `/integracoes/${data.id}/baileys/testar`,
      {
        tenantId,
        method: "POST",
        body: {
          telefone: data.telefone,
          mensagem: data.mensagem,
        },
      },
    );
  });
