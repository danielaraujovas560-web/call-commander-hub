import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth/require-auth";
import { authenticatedAgentFetch } from "@/lib/agent.server";
export const auditLabels: Record<string, string> = {
  "auth.login": "Login no painel",
  "diagnostics.export": "Exportação de métricas",
  "diagnostics.thresholds": "Limites de alertas",
  "audit.export": "Exportação de auditoria",
  "cdr.export": "Exportação de relatório",
  "audit.retention": "Política de retenção",
  "auth.logout": "Logout do painel",
  "softphone.login": "Login do softphone",
  "softphone.refresh": "Renovação de sessão do softphone",
  "softphone.logout": "Logout do softphone",
  "tenants.upsert": "Cadastro de tenant",
  "notifications.read": "Notificação lida",
  "diagnostics.simulation": "Simulação de incidentes",
  "recordings.access": "Acesso a gravação",
  "cdr.ai_access": "Consulta de extrato de IA",
  "siptrace.access": "Consulta de SIP Trace",
  "conferences.mute": "Controle de áudio em conferência",
  "users.create": "Usuário criado",
  "users.update": "Usuário editado",
  "users.delete": "Usuário excluído",
  "users.role": "Perfil de usuário",
  "tenants.link": "Vínculo de cliente",
  "tenants.unlink": "Remoção de vínculo",
  "clients.create": "Cliente criado",
  "clients.update": "Cliente editado",
  "clients.limits": "Limites do cliente",
  "clients.delete": "Cliente excluído",
  "config.update": "Configuração geral",
  "firewall.apply": "Firewall · Aplicação da regra",
  "audio.cleanup": "Áudios · Remoção do arquivo",
  "firewall.create": "Regra de firewall incluída",
  "firewall.delete": "Regra de firewall removida",
  "diagnostics.ack": "Reconhecimento de incidente",
  "notifications.configure": "Configuração de notificações",
  "notifications.test": "Teste de notificação",
  "notifications.connect": "Conexão WhatsApp administrativa",
  "notifications.disconnect": "Desconexão WhatsApp administrativa",
  "extensions.bulk_create": "Ramais · Criação em lote",
  "extensions.bulk_delete": "Ramais · Exclusão em lote",
  "extensions.password": "Ramais · Redefinição de senha",
  "queues.active": "Filas · Ativação/desativação",
  "queue_members.verify": "Agentes de fila · Verificação na fila",
  "queue_members.create": "Agentes de fila · Criação",
  "queue_members.update": "Agentes de fila · Alteração",
  "queue_members.delete": "Agentes de fila · Exclusão",
  "ivrs.active": "URAs · Ativação/desativação",
  "ivr_options.create": "Opções de URA · Criação",
  "ivr_options.update": "Opções de URA · Alteração",
  "ivr_options.delete": "Opções de URA · Exclusão",
  "rules.predefined": "Regras · Regras predefinidas",
  "rules.bulk_delete": "Regras · Exclusão em lote",
  "extension_schedule.members": "Horário de ramais · Alteração de membros",
  "tenant_blacklist.create": "Blacklist do cliente · Criação",
  "tenant_blacklist.update": "Blacklist do cliente · Alteração",
  "tenant_blacklist.delete": "Blacklist do cliente · Exclusão",
  "integrations.connect": "Integrações · Conexão",
  "integrations.disconnect": "Integrações · Desconexão",
  "integrations.test": "Integrações · Teste",
  "audio.create": "Áudios · Criação",
  "audio.update": "Áudios · Alteração",
  "audio.delete": "Áudios · Exclusão",
  "extensions.create": "Ramais · Criação",
  "extensions.update": "Ramais · Alteração",
  "extensions.delete": "Ramais · Exclusão",
  "trunks.create": "Troncos · Criação",
  "trunks.update": "Troncos · Alteração",
  "trunks.delete": "Troncos · Exclusão",
  "queues.create": "Filas · Criação",
  "queues.update": "Filas · Alteração",
  "queues.delete": "Filas · Exclusão",
  "ivrs.create": "URAs · Criação",
  "ivrs.update": "URAs · Alteração",
  "ivrs.delete": "URAs · Exclusão",
  "routing.create": "Roteamento · Criação",
  "routing.update": "Roteamento · Alteração",
  "routing.delete": "Roteamento · Exclusão",
  "rules.create": "Regras · Criação",
  "rules.update": "Regras · Alteração",
  "rules.delete": "Regras · Exclusão",
  "schedule.create": "Horário de atendimento · Criação",
  "schedule.update": "Horário de atendimento · Alteração",
  "schedule.delete": "Horário de atendimento · Exclusão",
  "extension_schedule.create": "Horário de ramais · Criação",
  "extension_schedule.update": "Horário de ramais · Alteração",
  "extension_schedule.delete": "Horário de ramais · Exclusão",
  "conferences.create": "Conferências · Criação",
  "conferences.update": "Conferências · Alteração",
  "conferences.delete": "Conferências · Exclusão",
  "ai.create": "IA · Criação",
  "ai.update": "IA · Alteração",
  "ai.delete": "IA · Exclusão",
  "voices.create": "Vozes IA · Criação",
  "voices.update": "Vozes IA · Alteração",
  "voices.delete": "Vozes IA · Exclusão",
  "surveys.create": "Pesquisa de satisfação · Criação",
  "surveys.update": "Pesquisa de satisfação · Alteração",
  "surveys.delete": "Pesquisa de satisfação · Exclusão",
  "integrations.create": "Integrações · Criação",
  "integrations.update": "Integrações · Alteração",
  "integrations.delete": "Integrações · Exclusão",
};
export const auditResources: Record<string, string> = {
  auth: "Autenticação",
  softphone: "Softphone",
  audit: "Auditoria",
  tenants: "Vínculos / tenants",
  notifications: "Notificações",
  diagnostics: "Diagnóstico",
  recordings: "Gravações",
  cdr: "CDR",
  siptrace: "SIP Trace",
  conferences: "Conferências",
  users: "Usuários",
  clients: "Clientes",
  config: "Configurações",
  firewall: "Firewall",
  extensions: "Ramais",
  queues: "Filas",
  queue_members: "Agentes de fila",
  ivrs: "URAs",
  ivr_options: "Opções de URA",
  rules: "Regras",
  extension_schedule: "Horário de ramais",
  tenant_blacklist: "Blacklist do cliente",
  integrations: "Integrações",
  audio: "Áudios",
  trunks: "Troncos",
  routing: "Roteamento",
  schedule: "Horário de atendimento",
  ai: "IA",
  voices: "Vozes IA",
  surveys: "Pesquisa de satisfação",
};
export const auditOperations: Record<string, string> = {
  apply: "Aplicação da regra",
  cleanup: "Remoção do arquivo",
  verify: "Verificação na fila",
  create: "Criação",
  update: "Alteração",
  delete: "Exclusão",
  bulk_create: "Criação em lote",
  bulk_delete: "Exclusão em lote",
  login: "Login",
  logout: "Logout",
  refresh: "Renovação de sessão",
  export: "Exportação",
  retention: "Política de retenção",
  upsert: "Cadastro / atualização",
  read: "Leitura",
  simulation: "Simulação",
  access: "Consulta",
  ai_access: "Consulta de IA",
  mute: "Controle de áudio",
  role: "Alteração de perfil",
  link: "Vínculo",
  unlink: "Desvínculo",
  limits: "Alteração de limites",
  ack: "Reconhecimento",
  configure: "Configuração",
  thresholds: "Limites de alertas",
  test: "Teste",
  connect: "Conexão",
  disconnect: "Desconexão",
  password: "Redefinição de senha",
  active: "Ativação / desativação",
  predefined: "Regras predefinidas",
  members: "Alteração de membros",
};
export type AuditFilters = {
  category: string;
  operation: string;
  page: number;
  days: number;
  action: string;
  actor: string;
  tenant: string;
  resource: string;
  outcome: string;
  from: string;
  to: string;
};
export type AuditOutcome = "success" | "failure" | "unchanged" | "observed" | "unverified";
export const auditOutcomeLabels: Record<AuditOutcome, string> = {
  success: "Concluído",
  failure: "Falha",
  unchanged: "Sem alteração",
  observed: "Alteração observada",
  unverified: "Não confirmado",
};
export const auditErrorLabels: Record<string, string> = {
  validation: "Dados obrigatórios ausentes ou inválidos",
  authentication: "Autenticação inválida",
  forbidden: "Acesso não autorizado",
  not_found: "Recurso não encontrado",
  conflict: "Conflito ou duplicidade",
  rate_limited: "Limite de requisições excedido",
  server_error: "Falha no processamento ou na persistência",
  rejected: "Operação rejeitada",
};
export type AuditValue = string | number | boolean | null;
export type AuditField = {
  key: string;
  before: AuditValue;
  after: AuditValue;
  state: "added" | "removed" | "changed" | "unchanged";
  protected: boolean;
};
export type AuditChanges =
  | { key: string; before: AuditValue; after: AuditValue }
  | { mode: "observed" | "configuration" | "transactional"; fields: AuditField[] };
export type AuditItem = {
  id: string;
  created_at: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  resource_id: string | null;
  tenant_id: number | null;
  client_name?: string | null;
  source_ip?: string | null;
  source_kind?: string | null;
  user_agent?: string | null;
  http_status: number;
  outcome: AuditOutcome;
  error_code: string | null;
  attempted: string[];
  changes: AuditChanges | null;
};
export type AuditPage = {
  page: number;
  limit: number;
  total: number;
  items: AuditItem[];
  status: {
    ready: boolean;
    pending: number;
    written: number;
    failed: number;
    dropped: number;
    environment: string;
  };
};
export const getAdminAudit = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((data: AuditFilters) => data)
  .handler(async ({ context, data }) => {
    if (context.role !== "admin") throw Error("Acesso restrito.");
    const params = auditParams(data);
    return authenticatedAgentFetch<AuditPage>(context, "/admin/audit?" + params);
  });

function auditParams(data: AuditFilters) {
  const params = new URLSearchParams({
    page: String(data.page),
    days: String(data.days || 1),
    limit: "50",
  });
  for (const key of [
    "action",
    "category",
    "operation",
    "actor",
    "tenant",
    "resource",
    "outcome",
    "from",
    "to",
  ] as const) {
    if (data[key]) params.set(key, data[key].trim());
  }
  return params;
}
export const exportAdminAudit = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((data: { filters: AuditFilters; format: "csv" | "xlsx" }) => data)
  .handler(async ({ context, data }) => {
    if (context.role !== "admin") throw Error("Acesso restrito.");
    const params = auditParams(data.filters);
    params.set("format", data.format);
    return authenticatedAgentFetch<{ filename: string; content: string; count: number }>(
      context,
      "/admin/audit/export?" + params,
      { timeoutMs: 30000 },
    );
  });

export type AuditRetention = {
  days: number;
  environment: string;
  lastRun: string | null;
  lastDeleted: number;
  lastError: boolean;
  running: boolean;
};
export const getAuditRetention = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    if (context.role !== "admin") throw Error("Acesso restrito.");
    return authenticatedAgentFetch<AuditRetention>(context, "/admin/audit/retention");
  });
export const saveAuditRetention = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((data: { days: number; confirm: boolean }) => data)
  .handler(async ({ context, data }) => {
    if (context.role !== "admin") throw Error("Acesso restrito.");
    return authenticatedAgentFetch<AuditRetention>(context, "/admin/audit/retention", {
      method: "PUT",
      body: data,
    });
  });
