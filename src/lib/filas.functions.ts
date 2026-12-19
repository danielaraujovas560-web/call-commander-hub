import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveTenantId } from "./tenant.server";
import { authenticatedAgentFetch } from "./agent.server";

export type TransbordoFilaTipo = "ramal" | "fila" | "externo" | "integracao";

export interface Fila {
  name: string;
  display_name: string;
  description: string | null;
  ativo: boolean;
  strategy: string | null;
  ringinuse: "yes" | "no" | null;
  timeout: number | null;
  fila_timeout?: number | null;
  retry?: number | null;
  maxlen: number | null;
  musiconhold: string | null;
  gravacao?: boolean;
  membros: number;
  pesquisa: boolean;
  pesquisa_id: number | null;
  transbordo_entrada: TransbordoFilaTipo | null;
  transbordo_destino: string | null;
}

export interface FilaAgente {
  id: string;
  interface: string;
  penalty: number | null;
  membername: string | null;
  ramal: string | null;
}

export interface FilaQueueConfig {
  tenant_id: number;
  name: string;
  musiconhold: string | null;
  strategy: string | null;
  timeout: number | null;
  ringinuse: "yes" | "no" | null;
  maxlen: number | null;
}

const FilaBaseSchema = z.object({
  tenant_id: z.number().int().positive().optional(),
  display_name: z.coerce.string().trim().min(1).max(120),
  description: z.coerce.string().trim().max(255).optional().or(z.literal("")),
  musiconhold: z.coerce.string().min(1),
  strategy: z
    .enum(["ringall", "rrmemory", "leastrecent", "fewestcalls", "random"])
    .default("ringall"),
  ringinuse: z.enum(["no", "yes"]),
  timeout: z.coerce.number().int().min(0).max(3600).default(15),
  fila_timeout: z.coerce.number().int().min(0).max(3600).default(0),
  retry: z.coerce.number().int().min(0).max(3600).default(5),
  gravacao: z.boolean().default(false),
  ativo: z.boolean().default(true),
  pesquisa: z.boolean().default(false),
  pesquisa_id: z.number().int().positive().optional(),
  transbordo_entrada: z.enum(["ramal", "fila", "externo", "integracao"]).nullable().optional(),
  transbordo_destino: z.string().trim().max(120).nullable().optional(),
});

const FilaInput = FilaBaseSchema.superRefine((val, ctx) => {
  if (val.transbordo_entrada && !val.transbordo_destino) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["transbordo_destino"],
      message: "Selecione ou informe o destino do transbordo.",
    });
  }
});

const FilaUpdate = FilaBaseSchema.partial()
  .extend({
    name: z.string().min(1),
    tenant_id: z.number().int().positive().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.transbordo_entrada && !val.transbordo_destino) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["transbordo_destino"],
        message: "Selecione ou informe o destino do transbordo.",
      });
    }
  });

const ToggleFilaAtivoInput = z.object({
  name: z.string().trim().min(1),
  tenant_id: z.number().int().positive().optional(),
  ativo: z.boolean(),
});

const TenantOnly = z
  .object({ tenant_id: z.number().int().positive().optional() })
  .optional()
  .transform((v) => v ?? {});

export const listFilas = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((d: unknown) => TenantOnly.parse(d))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    const res = await authenticatedAgentFetch<{ filas: Fila[] }>(
      context,
      `/filas?tenant=${tenantId}`,
      { tenantId },
    );
    return { tenantId, filas: res.filas ?? [] };
  });

export const createFila = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => FilaInput.parse(d))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    const { tenant_id: _i, ...body } = data;
    return await authenticatedAgentFetch<{ ok: true; name: string }>(context, "/filas", {
      method: "POST",
      tenantId,
      body,
    });
  });

export const updateFila = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => FilaUpdate.parse(d))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    const { name, tenant_id: _i, ...body } = data;
    return await authenticatedAgentFetch<{ ok: true }>(context, `/filas/${name}`, {
      method: "PUT",
      tenantId,
      body,
    });
  });

export const deleteFila = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) =>
    z
      .object({ name: z.string().min(1), tenant_id: z.number().int().positive().optional() })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return await authenticatedAgentFetch<{ ok: true; applicationPending?: boolean }>(
      context,
      `/filas/${data.name}`,
      { method: "DELETE", tenantId },
    );
  });

export const toggleFilaAtivo = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => ToggleFilaAtivoInput.parse(d))
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return await authenticatedAgentFetch<{ ok: true; applicationPending?: boolean }>(
      context,
      `/filas/${data.name}/ativo`,
      {
        method: "PUT",
        tenantId,
        body: { ativo: data.ativo },
      },
    );
  });

export const getFilaAgentes = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((d: unknown) =>
    z
      .object({
        tenant_id: z.number().int().positive().optional(),
        name: z.string().min(1),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    const res = await authenticatedAgentFetch<{
      fila: Fila;
      agentes: FilaAgente[];
      queue: FilaQueueConfig | null;
    }>(context, `/filas/${data.name}/agentes`, { tenantId });
    return res;
  });

type MemberResult = {
  ok: true;
  id: string;
  persisted: true;
  applied: "confirmed" | "unverified";
};

export const addFilaAgente = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) =>
    z
      .object({
        tenant_id: z.number().int().positive().optional(),
        name: z.string().min(1),
        ramal: z.string().min(1),
        penalty: z.coerce.number().int().min(0).max(100).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return await authenticatedAgentFetch<MemberResult>(context, `/filas/${data.name}/agentes`, {
      method: "POST",
      tenantId,
      timeoutMs: 25_000,
      body: { ramal: data.ramal, penalty: data.penalty },
    });
  });

export const removeFilaAgente = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) =>
    z
      .object({
        tenant_id: z.number().int().positive().optional(),
        agente_id: z.string().min(1),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return await authenticatedAgentFetch<MemberResult>(
      context,
      `/filas/agentes/${data.agente_id}`,
      {
        method: "DELETE",
        tenantId,
        timeoutMs: 25_000,
      },
    );
  });

export const setFilaAgentePenalty = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) =>
    z
      .object({
        tenant_id: z.number().int().positive().optional(),
        agente_id: z.string().min(1),
        penalty: z.coerce.number().int().min(0).max(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const tenantId = await resolveTenantId(context.token, data.tenant_id);
    return await authenticatedAgentFetch<MemberResult>(
      context,
      `/filas/agentes/${data.agente_id}`,
      {
        method: "PUT",
        tenantId,
        timeoutMs: 25_000,
        body: { penalty: data.penalty },
      },
    );
  });
