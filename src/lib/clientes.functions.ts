import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/require-auth";
import { getActiveTenantCookie } from "@/lib/tenant.session";

export type Cliente = {
  id: string;
  user_id: string | null;
  tenant_id: number;
  cnpj: string;
  razao_social: string;
  email: string;
  login: string | null;
  quantidade_ramais: number;
  quantidade_filas?: number;
  quantidade_uras?: number;
  ativo: boolean;
  created_at: string;
  updated_at: string;
};

// ---------- LIST ----------
// Admin vê todos; cliente vê só os tenants vinculados a ele — isso já é
// filtrado dentro do pabx-agent (GET /clientes), sem precisar de RLS aqui.
export const listClientes = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { agentFetch } = await import("./agent.server");
    const res = await agentFetch<{ clientes: Cliente[] }>("/clientes", {
      bearerToken: context.token,
    });
    return { clientes: res.clientes ?? [] };
  });

// ---------- CREATE ----------
// Clientes são criados sem usuário. O admin cria o usuário separadamente
// em "Administração → Usuários" e vincula ao tenant deste cliente.
// O pabx-agent já cria/atualiza o tenant no MariaDB na mesma transação.
const createSchema = z.object({
  cnpj: z.string().trim().min(11).max(20),
  razao_social: z.string().trim().min(1).max(180),
  email: z.string().trim().email().max(255),
  tenant_id: z.number().int().positive(),
  quantidade_ramais: z.number().int().min(0).max(10000).default(0),
});

export const createCliente = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => createSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { agentFetch } = await import("./agent.server");
    const res = await agentFetch<{ ok: true; cliente: Cliente }>("/clientes", {
      method: "POST",
      bearerToken: context.token,
      body: data,
    });
    return res;
  });

// ---------- UPDATE ----------
const updateSchema = z.object({
  id: z.string().uuid(),
  cnpj: z.string().trim().min(11).max(20).optional(),
  razao_social: z.string().trim().min(1).max(180).optional(),
  email: z.string().trim().email().max(255).optional(),
  ativo: z.boolean().optional(),
});

const updateClienteConfiguracoesSchema = z.object({
  id: z.string().uuid(),
  quantidade_ramais: z.number().nonnegative().optional(),
  quantidade_filas: z.number().nonnegative().optional(),
  quantidade_uras: z.number().nonnegative().optional(),
});

export const updateCliente = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => updateSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { agentFetch } = await import("./agent.server");
    const { id, ...body } = data;
    return await agentFetch<{ ok: true }>(`/clientes/${id}`, {
      method: "PUT",
      bearerToken: context.token,
      body,
    });
  });

export const updateClienteConfiguracoes = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => updateClienteConfiguracoesSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { agentFetch } = await import("./agent.server");
    const { id, ...body } = data;
    return await agentFetch<{ ok: true }>(`/clientes/${id}/configuracoes`, {
      method: "PUT",
      bearerToken: context.token,
      body,
    });
  });

// ---------- DELETE ----------
export const deleteCliente = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { agentFetch } = await import("./agent.server");
    return await agentFetch<{ ok: true; cleanupPending?: boolean }>(`/clientes/${data.id}`, {
      method: "DELETE",
      bearerToken: context.token,
    });
  });

// ---------- GET ONE (for cliente detail page) ----------
export const getClienteByTenant = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((d: unknown) =>
    z.object({ tenant_id: z.number().int().positive().optional() }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const tenantId = data?.tenant_id ?? (await getActiveTenantCookie());
    if (!tenantId || isNaN(Number(tenantId))) {
      return { cliente: null };
    }
    const { agentFetch } = await import("./agent.server");
    const res = await agentFetch<{ cliente: Cliente | null }>(`/clientes/by-tenant/${tenantId}`, {
      bearerToken: context.token,
    });
    return { cliente: res.cliente };
  });

// ----------- CDR DASHBOARD -------------

export const getDailyCallSummary = createServerFn({
  method: "GET",
})
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { agentFetch } = await import("./agent.server");

    return await agentFetch<{
      ok: boolean;
      today: {
        total: number | string;
        duracao_total: number | string;
        duracao_media: number | string;
      };
      calls: {
        tipo_chamada: string;
        status: string;
        quantidade: number | string;
      }[];
      yesterday: {
        total: number | string;
      };
    }>("/dashboard/call-summary", {
      bearerToken: context.token,
    });
  });
