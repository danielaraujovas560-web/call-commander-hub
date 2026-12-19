import { describeAuditDevice } from "@/lib/audit-device";
import { useState, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ClipboardList,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Search,
  Eye,
  AlertTriangle,
  Download,
} from "lucide-react";
import { AccessDeniedError, AccessDeniedBoundary } from "@/components/access-denied";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  auditResources,
  auditOperations,
  auditLabels,
  auditOutcomeLabels,
  auditErrorLabels,
  getAdminAudit,
  exportAdminAudit,
  type AuditFilters,
  type AuditItem,
  type AuditChanges,
  type AuditField,
} from "@/lib/admin-audit.functions";

export const Route = createFileRoute("/_authenticated/admin/auditoria")({
  head: () => ({ meta: [{ title: "Auditoria — Painel PABX" }] }),
  beforeLoad: ({ context }) => {
    if (context.user?.role !== "admin") throw new AccessDeniedError();
  },
  errorComponent: AccessDeniedBoundary,
  component: AuditPage,
});
const initial: AuditFilters = {
  page: 1,
  days: 1,
  category: "",
  operation: "",
  action: "",
  actor: "",
  tenant: "",
  resource: "",
  outcome: "",
  from: "",
  to: "",
};
const date = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(v);
  return m ? m[3] + "/" + m[2] + "/" + m[1] + " " + m[4] : v;
};
const reportNames = new Map([
  ["auditoria", "Auditoria"],
  ["geral", "Geral"],
  ["fila", "Fila"],
  ["ura", "URA"],
  ["ura-ia", "URA com IA"],
  ["ddd", "DDD"],
  ["satisfacao", "Satisfação"],
  ["pesquisa", "Satisfação"],
  ["cidades-entrada", "DDD de entrada"],
  ["cidades-saida", "DDD de saída"],
]);
function exportTitle(item: AuditItem) {
  if (item.action === "diagnostics.export") {
    const [group, format, window] = (item.resource_id ?? "").split(".");
    const groups = new Map([
      ["all", "Todas as métricas"],
      ["host", "Infraestrutura"],
      ["telephony", "Telefonia e RTP"],
      ["database", "MariaDB"],
    ]);
    const label = groups.get(group);
    if (!label || !["csv", "xlsx"].includes(format) || !/^(5|10|15|30|60)min$/.test(window))
      return "Exportação de métricas";
    return `Exportação ${format === "csv" ? "CSV" : "Excel"} · ${label} · ${window === "60min" ? "1 hora" : window.replace("min", " min")}`;
  }
  if (item.action !== "audit.export" && item.action !== "cdr.export") return null;
  const [type, format] = (item.resource_id ?? "").split(".");
  const report = reportNames.get(type);
  if (!report || (format !== "csv" && format !== "xlsx")) return null;
  return `Exportação ${format === "csv" ? "CSV" : "Excel"} · ${report}`;
}
const title = (item: AuditItem) => exportTitle(item) || auditLabels[item.action] || item.action;
const value = (v: unknown) =>
  v === null || v === undefined
    ? "Não registrado"
    : v === true || v === "true"
      ? "Ativo"
      : v === false || v === "false"
        ? "Inativo"
        : String(v);
const fieldLabels: Record<string, string> = {
  nome: "Nome",
  display_name: "Nome de exibição",
  ramal: "Ramal",
  tronco: "Tronco",
  ddd: "DDD",
  callerid: "Caller ID",
  senha: "Senha SIP",
  senha_hash: "Hash da senha",
  role: "Perfil",
  ativo: "Ativo",
  ativa: "Ativa",
  gravacao: "Gravação",
  porta: "Porta",
  tipo: "Tipo",
  nome_pesquisa: "Nome da pesquisa",
  monitorEnabled: "Monitoramento",
  notificationsEnabled: "Notificações externas",
  "telegram.token": "Token Telegram",
  "webhook.headers": "Headers do webhook",
  "webhook.url": "URL do webhook",
};
function fieldValue(v: unknown) {
  return v === null
    ? "Sem valor"
    : v === undefined
      ? "Não registrado"
      : v === true
        ? "Sim"
        : v === false
          ? "Não"
          : String(v);
}
function AuditDiff({ changes }: { changes: AuditChanges | null }) {
  const [showAll, setShowAll] = useState(true);
  if (!changes)
    return (
      <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
        Não há comparação capturada para este evento.
      </p>
    );
  const fields: AuditField[] =
    "fields" in changes
      ? changes.fields
      : [
          {
            key: changes.key,
            before: changes.before,
            after: changes.after,
            state: Object.is(changes.before, changes.after) ? "unchanged" : "changed",
            protected: false,
          },
        ];
  const edited = fields.filter((f) => f.state !== "unchanged"),
    same = fields.length - edited.length;
  const label = {
    changed: "Alterado",
    unchanged: "Mantido",
    added: "Adicionado",
    removed: "Removido",
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="border-amber-500/30 text-amber-600">
          {edited.length} alterado(s)
        </Badge>
        <Badge variant="secondary">{same} mantido(s)</Badge>
        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? "Mostrar só alterações" : "Mostrar todos os campos"}
        </Button>
      </div>
      <div className="max-h-[44vh] overflow-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
            <tr>
              {["Campo", "Antes", "Depois", "Situação"].map((v) => (
                <th key={v} className="px-3 py-2 font-medium">
                  {v}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {(showAll ? fields : edited).map((f) => (
              <tr
                key={f.key}
                className={f.state === "unchanged" ? "text-muted-foreground" : "bg-amber-500/5"}
              >
                <td className="break-words px-3 py-2 font-medium">{fieldLabels[f.key] || f.key}</td>
                <td className="max-w-48 break-all px-3 py-2">
                  {f.protected ? "Protegido" : fieldValue(f.before)}
                </td>
                <td className="max-w-48 break-all px-3 py-2">
                  {f.protected ? "Protegido" : fieldValue(f.after)}
                </td>
                <td className="px-3 py-2">
                  <Badge
                    variant="outline"
                    className={f.state === "unchanged" ? "" : "border-amber-500/30 text-amber-600"}
                  >
                    {label[f.state]}
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!showAll && !edited.length && (
          <p className="p-4 text-sm text-muted-foreground">
            Nenhuma mudança nos campos capturados.
          </p>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Campos protegidos têm seus valores ocultos.</p>
    </div>
  );
}

function Result({ item }: { item: AuditItem }) {
  const color =
    item.outcome === "success"
      ? "border-emerald-500/30 text-emerald-600"
      : item.outcome === "failure"
        ? "border-red-500/30 text-red-600"
        : item.outcome === "observed" || item.outcome === "unverified"
          ? "border-amber-500/30 text-amber-600"
          : "";
  return (
    <Badge variant="outline" className={color}>
      {auditOutcomeLabels[item.outcome] || "Não confirmado"}
    </Badge>
  );
}
function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <Select value={value || "all"} onValueChange={(v) => onChange(v === "all" ? "" : v)}>
        <SelectTrigger aria-label={label} className="bg-background">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([v, l]) => (
            <SelectItem key={v} value={v}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
function AuditPage() {
  const { user } = Route.useRouteContext();
  const storageKey = "pabx:audit:period:v1:" + String(user?.userId ?? "");
  const [restored, setRestored] = useState(false);
  const [draft, setDraft] = useState(initial),
    [filters, setFilters] = useState(initial),
    [selected, setSelected] = useState<AuditItem | null>(null);
  useEffect(() => {
    let period = { days: 1, from: "", to: "" };
    try {
      const p = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (p && [1, 7, 30, 90].includes(p.days)) period = { days: p.days, from: "", to: "" };
      else if (
        p?.days === 0 &&
        /^\d{4}-\d{2}-\d{2}$/.test(p.from) &&
        /^\d{4}-\d{2}-\d{2}$/.test(p.to) &&
        p.from <= p.to &&
        Date.parse(p.to) - Date.parse(p.from) <= 90 * 86400000
      )
        period = p;
    } catch {
      // O período padrão continua disponível quando o armazenamento não pode ser lido.
    }
    setDraft({ ...initial, ...period });
    setFilters({ ...initial, ...period });
    setRestored(true);
  }, [storageKey]);
  function savePeriod(f: AuditFilters) {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ days: f.days, from: f.from, to: f.to }));
    } catch {
      // O filtro ativo permanece válido mesmo sem persistência local.
    }
  }
  const load = useServerFn(getAdminAudit);
  const download = useServerFn(exportAdminAudit);
  const exporting = useMutation({
    mutationFn: async (format: "csv" | "xlsx") => {
      const file = await download({ data: { filters, format } });
      const bytes = Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(
        new Blob([bytes], {
          type:
            format === "csv"
              ? "text/csv;charset=utf-8"
              : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = file.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return file.count;
    },
    onSuccess: (n) => {
      toast.success(n + " registros exportados");
      void q.refetch();
    },
    onError: () =>
      toast.error("Não foi possível exportar. Reduza o filtro para até 1000 registros."),
  });
  const q = useQuery({
    queryKey: ["admin-audit", filters],
    queryFn: () => load({ data: filters }),
    enabled: restored,
    retry: false,
    refetchInterval: 30000,
  });
  const update = <K extends keyof AuditFilters>(key: K, v: AuditFilters[K]) =>
    setDraft((s) => ({ ...s, [key]: v }));
  const data = q.data,
    pages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.limit ?? 50)));
  return (
    <div className="space-y-4 p-2 md:p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold">
            <ClipboardList className="h-5 w-5" />
            Auditoria
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Histórico das operações administrativas e dos clientes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={exporting.isPending || !data?.total}
            onClick={() => exporting.mutate("csv")}
          >
            <Download className="mr-2 h-4 w-4" />
            CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={exporting.isPending || !data?.total}
            onClick={() => exporting.mutate("xlsx")}
          >
            <Download className="mr-2 h-4 w-4" />
            Excel
          </Button>
          <Button variant="outline" size="sm" disabled={q.isFetching} onClick={() => q.refetch()}>
            <RefreshCw className={"mr-2 h-4 w-4 " + (q.isFetching ? "animate-spin" : "")} />
            Atualizar
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Registros no filtro", data?.total],
          ["Gravados nesta execução", data?.status.written],
          ["Falhas de gravação", data?.status.failed],
          ["Descartados", data?.status.dropped],
        ].map(([label, n]) => (
          <Card key={label} className="shadow-sm">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="mt-2 text-xl font-semibold tabular-nums">{n ?? "—"}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      {data && (
        <p className="text-xs text-muted-foreground">
          Ambiente: {data.status.environment === "dev" ? "DEV" : "Produção"} · MariaDB:{" "}
          {data.status.ready ? "Inicializado" : "Indisponível"} · Pendentes: {data.status.pending}
        </p>
      )}
      {data && (data.status.failed > 0 || data.status.dropped > 0) && (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-amber-500/40 p-3 text-sm text-amber-600"
        >
          <AlertTriangle className="h-4 w-4" />
          Há registros que não puderam ser persistidos nesta execução.
        </p>
      )}
      <Card className="shadow-sm">
        <CardHeader className="p-4">
          <CardTitle className="text-base">Filtrar registros</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-0">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (
                draft.days === 0 &&
                (!draft.from ||
                  !draft.to ||
                  draft.from > draft.to ||
                  (Date.parse(draft.to) - Date.parse(draft.from)) / 86400000 > 90)
              ) {
                toast.error("Informe um intervalo válido de até 91 dias.");
                return;
              }
              savePeriod({
                ...draft,
                from: draft.days === 0 ? draft.from : "",
                to: draft.days === 0 ? draft.to : "",
              });
              setFilters({
                ...draft,
                actor: draft.actor.trim(),
                resource: draft.resource.trim(),
                from: draft.days === 0 ? draft.from : "",
                to: draft.days === 0 ? draft.to : "",
                page: 1,
              });
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Filter
                label="Período"
                value={String(draft.days)}
                onChange={(v) => update("days", Number(v))}
                options={[
                  ["1", "Últimas 24 horas"],
                  ["7", "Últimos 7 dias"],
                  ["30", "Últimos 30 dias"],
                  ["90", "Últimos 90 dias"],
                  ["0", "Personalizado"],
                ]}
              />
              <Filter
                label="Recurso"
                value={draft.category}
                onChange={(v) => update("category", v)}
                options={[["all", "Todos os recursos"], ...Object.entries(auditResources)]}
              />
              <Filter
                label="Ação"
                value={draft.operation}
                onChange={(v) => update("operation", v)}
                options={[["all", "Todas as ações"], ...Object.entries(auditOperations)]}
              />
              <Filter
                label="Resultado"
                value={draft.outcome}
                onChange={(v) => update("outcome", v)}
                options={[["all", "Todos"], ...Object.entries(auditOutcomeLabels)]}
              />
              <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
                Responsável
                <Input
                  value={draft.actor}
                  onChange={(e) => update("actor", e.target.value)}
                  placeholder="Nome, ID ou ramal"
                  maxLength={128}
                />
              </label>
              <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
                Cliente
                <Input
                  value={draft.tenant}
                  onChange={(e) => update("tenant", e.target.value)}
                  placeholder="Nome ou ID do cliente"
                />
              </label>
              <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
                ID do recurso
                <Input
                  value={draft.resource}
                  onChange={(e) => update("resource", e.target.value.trim())}
                  placeholder="Ex.: 12000"
                  maxLength={128}
                />
              </label>
            </div>
            {draft.days === 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
                  Data inicial
                  <Input
                    type="date"
                    required
                    value={draft.from}
                    max={draft.to || undefined}
                    onChange={(e) => update("from", e.target.value)}
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
                  Data final
                  <Input
                    type="date"
                    required
                    value={draft.to}
                    min={draft.from || undefined}
                    onChange={(e) => update("to", e.target.value)}
                  />
                </label>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setDraft(initial);
                  setFilters(initial);
                  savePeriod(initial);
                }}
              >
                Limpar
              </Button>
              <Button type="submit" size="sm">
                <Search className="mr-2 h-4 w-4" />
                Filtrar
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      <Card className="min-w-0 shadow-sm">
        <CardHeader className="p-4">
          <CardTitle className="text-base">Histórico de atividades</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-0">
          {q.isError ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive"
            >
              Não foi possível consultar a auditoria. Verifique o MariaDB e os filtros.
            </p>
          ) : q.isLoading ? (
            <p className="p-4 text-sm text-muted-foreground">Carregando registros…</p>
          ) : !data?.items.length ? (
            <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              Nenhum registro neste filtro.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    {[
                      "Data e hora",
                      "Responsável",
                      "Recurso",
                      "Ação",
                      "Cliente",
                      "Resultado",
                      "Detalhes",
                    ].map((l) => (
                      <th key={l} className="px-3 py-3 font-medium">
                        {l}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.items.map((item) => (
                    <tr key={item.id} className="hover:bg-muted/30">
                      <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                        <p className="font-medium">{date(item.created_at).split(" ")[0]}</p>
                        <p className="text-xs text-muted-foreground">
                          {date(item.created_at).split(" ")[1] || "—"}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium">
                          {item.actor_name ||
                            (!item.actor_id
                              ? item.action.startsWith("softphone.") && item.resource_id
                                ? "Ramal " + item.resource_id
                                : "Não identificado"
                              : "Usuário")}
                        </p>
                        <p
                          className="max-w-44 truncate text-xs text-muted-foreground"
                          title={item.actor_id || ""}
                        >
                          {item.actor_role === "admin"
                            ? "Administrador"
                            : item.actor_role === "cliente"
                              ? "Cliente"
                              : item.actor_role || "—"}
                        </p>
                      </td>
                      <td className="px-3 py-3 font-medium">
                        {auditResources[item.action.split(".")[0]] || item.action.split(".")[0]}
                      </td>
                      <td className="px-3 py-3 font-medium">
                        {exportTitle(item) ||
                          auditOperations[item.action.split(".")[1]] ||
                          title(item)}
                        {item.changes && "fields" in item.changes && (
                          <p className="text-xs font-normal text-muted-foreground">
                            {item.changes.fields.filter((f) => f.state !== "unchanged").length}{" "}
                            alterado(s) ·{" "}
                            {item.changes.fields.filter((f) => f.state === "unchanged").length}{" "}
                            mantido(s)
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <p>
                          {item.client_name ||
                            (item.tenant_id != null ? "Tenant " + item.tenant_id : "—")}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <Result item={item} />
                        {item.error_code && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {auditErrorLabels[item.error_code] || "Operação rejeitada"}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Ver detalhes"
                          onClick={() => setSelected(item)}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {data?.total ?? 0} registros · Página {filters.page} de {pages}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={q.isFetching || filters.page <= 1}
                onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                Anterior
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={q.isFetching || filters.page >= pages}
                onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
              >
                Próxima
                <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selected ? title(selected) : "Detalhes"}</DialogTitle>
            <DialogDescription>Registro somente para consulta.</DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-4">
              <Result item={selected} />
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[
                  ["Data e hora", date(selected.created_at)],
                  ["Responsável", selected.actor_name || selected.actor_id || "Não identificado"],
                  ["ID do usuário", selected.actor_id || "—"],
                  ["Perfil", selected.actor_role || "—"],
                  ["Tenant", selected.tenant_id ?? "—"],
                  ["Cliente", selected.client_name || "—"],
                  ["Recurso", auditResources[selected.action.split(".")[0]] || selected.action],
                  ["ID do recurso", selected.resource_id || "—"],
                  ["IP de origem", selected.source_ip || "Não identificado"],
                  [
                    "Origem",
                    selected.source_kind === "panel_proxy" || selected.source_kind === "local_proxy"
                      ? "Proxy configurado"
                      : selected.source_kind === "panel_unknown"
                        ? "Painel (IP não disponível)"
                        : selected.source_kind === "socket"
                          ? "Conexão direta / intermediário"
                          : "Não registrada",
                  ],
                  ["Registro", selected.id],
                ].map(([label, v]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="break-all">{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="rounded-lg border p-3 space-y-2">
                <p className="text-xs text-muted-foreground">
                  Navegador / dispositivo (informado pelo cliente)
                </p>
                <p className="font-medium">{describeAuditDevice(selected.user_agent).name}</p>
                <p className="text-sm text-muted-foreground">
                  {describeAuditDevice(selected.user_agent).os} ·{" "}
                  {describeAuditDevice(selected.user_agent).type}
                </p>
                {selected.user_agent && (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer">Exibir User-Agent original</summary>
                    <p className="mt-2 break-all">{selected.user_agent}</p>
                  </details>
                )}
              </div>
              {selected.outcome === "failure" ? (
                <div className="space-y-3">
                  <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                    <p className="font-medium text-destructive">
                      {auditErrorLabels[selected.error_code || "rejected"] || "Operação rejeitada"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Código de resposta: {selected.http_status}
                    </p>
                  </div>
                  <div>
                    <p className="mb-2 text-sm font-medium">Campos enviados na tentativa</p>
                    <div className="flex flex-wrap gap-2">
                      {(selected.attempted || []).map((k) => (
                        <Badge key={k} variant="outline">
                          {fieldLabels[k] || k}
                        </Badge>
                      ))}
                      {!selected.attempted?.length && (
                        <p className="text-sm text-muted-foreground">Nenhum campo registrado.</p>
                      )}
                    </div>
                  </div>
                  {selected.changes && <AuditDiff key={selected.id} changes={selected.changes} />}
                </div>
              ) : (
                <AuditDiff key={selected.id} changes={selected.changes} />
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
