import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BellRing, Send, Webhook, MessageCircle, ChevronDown, Settings2 } from "lucide-react";
import { ToggleAtivoBadge } from "@/components/toggle-ativo-badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import {
  getDiagnosticNotificationSettings,
  saveDiagnosticNotificationSettings,
  testDiagnosticNotification,
  connectDiagnosticBaileys,
  disconnectDiagnosticBaileys,
  type NotificationSettings,
  type NotificationUpdate,
} from "@/lib/diagnostic-notifications.functions";
export function DiagnosticNotificationSettings() {
  const qc = useQueryClient(),
    get = useServerFn(getDiagnosticNotificationSettings),
    save = useServerFn(saveDiagnosticNotificationSettings),
    test = useServerFn(testDiagnosticNotification),
    connect = useServerFn(connectDiagnosticBaileys),
    disconnect = useServerFn(disconnectDiagnosticBaileys);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["diagnostic-notification-settings"],
    queryFn: () => get(),
    retry: false,
    refetchInterval: (query) =>
      ["connecting", "qr_ready"].includes(query.state.data?.baileysStatus?.status || "")
        ? 2500
        : 10000,
  });
  const [form, setForm] = useState<NotificationSettings | null>(null),
    [token, setToken] = useState(""),
    [headers, setHeaders] = useState(""),
    [clearHeaders, setClearHeaders] = useState(false),
    [pending, setPending] = useState(false);
  const [expanded, setExpanded] = useState<"webhook" | "telegram" | "baileys" | null>(null);
  useEffect(() => {
    if (data && !form) setForm(data);
  }, [data, form]);
  const reload = async () => {
    await qc.invalidateQueries({ queryKey: ["diagnostic-notification-settings"] });
  };
  const update = <K extends keyof NotificationSettings>(key: K, value: NotificationSettings[K]) =>
    setForm((s) => (s ? { ...s, [key]: value } : s));
  const updateChannel = (name: "webhook" | "telegram" | "baileys", key: string, value: unknown) =>
    setForm((s) => (s ? { ...s, [name]: { ...s[name], [key]: value } } : s));
  async function persist() {
    if (!form) return;
    setPending(true);
    try {
      let values: Record<string, string> | null | undefined;
      if (clearHeaders) values = null;
      else if (headers.trim()) {
        const parsed: unknown = JSON.parse(headers);
        if (
          !parsed ||
          typeof parsed !== "object" ||
          Array.isArray(parsed) ||
          Object.values(parsed).some((v) => typeof v !== "string")
        )
          throw Error("Headers devem ser um objeto JSON de strings.");
        values = parsed as Record<string, string>;
      }
      const patch: NotificationUpdate = {
        monitorEnabled: form.monitorEnabled,
        notificationsEnabled: form.notificationsEnabled,
        minSeverity: form.minSeverity,
        events: form.events,
        webhook: {
          enabled: form.webhook.enabled,
          url: form.webhook.url,
          method: form.webhook.method,
          template: form.webhook.template,
          ...(values !== undefined ? { headers: values } : {}),
        },
        telegram: {
          enabled: form.telegram.enabled,
          chats: form.telegram.chats,
          ...(token.trim() ? { token: token.trim() } : {}),
        },
        baileys: { enabled: form.baileys.enabled, phones: form.baileys.phones },
      };
      const result = await save({ data: patch });
      setForm(result);
      setHeaders("");
      setToken("");
      setClearHeaders(false);
      await reload();
      if (result.applicationPending)
        toast.warning("Configurações salvas no banco. Confira a aplicação no monitor.");
      else toast.success("Configurações de diagnóstico salvas.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setPending(false);
    }
  }
  async function action(work: () => Promise<unknown>, success: string) {
    setPending(true);
    try {
      await work();
      toast.success(success);
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Operação indisponível.");
    } finally {
      setPending(false);
    }
  }
  const input =
    "mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const expand = (channel: "webhook" | "telegram" | "baileys") => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="w-full justify-between"
      aria-expanded={expanded === channel}
      onClick={() => setExpanded((v) => (v === channel ? null : channel))}
    >
      <span className="flex items-center gap-2">
        <Settings2 className="h-4 w-4" />
        {expanded === channel ? "Recolher" : "Configurar"}
      </span>
      <ChevronDown
        className={"h-4 w-4 transition-transform " + (expanded === channel ? "rotate-180" : "")}
      />
    </Button>
  );
  const toggle = (value: boolean, change: (v: boolean) => void) => (
    <ToggleAtivoBadge ativo={value} isPending={pending} onToggle={() => change(!value)} />
  );
  if (isLoading) return <p>Carregando módulo Diagnóstico...</p>;
  if (isError || !form) return <p role="alert">Configurações de diagnóstico indisponíveis.</p>;
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <BellRing className="h-5 w-5" />
        <div>
          <h2 className="font-semibold">Diagnóstico e Notificações</h2>
          <p className="text-sm text-muted-foreground">
            Gerencie o monitoramento de incidentes e os canais de envio.
          </p>
        </div>
      </div>
      <Card className="shadow-sm">
        <CardContent className="divide-y p-4">
          <div className="flex items-center justify-between gap-4 pb-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">Monitoramento de incidentes</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Acompanha as métricas e registra incidentes confirmados.
              </p>
            </div>
            <div className="shrink-0">
              {toggle(form.monitorEnabled, (v) => update("monitorEnabled", v))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-4 py-4 last:pb-0">
            <div className="min-w-0">
              <p className="text-sm font-medium">Notificações externas</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Envia notificações pelos canais configurados.
              </p>
            </div>
            <div className="shrink-0">
              {toggle(form.notificationsEnabled, (v) => update("notificationsEnabled", v))}
            </div>
          </div>
          {form.notificationsEnabled && (
            <div className="grid items-start gap-4 pt-4 lg:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <label
                  htmlFor="diagnostic-min-severity"
                  className="block text-sm font-medium leading-5"
                >
                  Gravidade mínima
                </label>
                <Select
                  value={form.minSeverity}
                  onValueChange={(v) => update("minSeverity", v as "warning" | "critical")}
                  disabled={pending}
                >
                  <SelectTrigger id="diagnostic-min-severity" className="h-10 bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="warning">Atenção e crítico</SelectItem>
                    <SelectItem value="critical">Somente crítico</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div
                role="group"
                aria-labelledby="diagnostic-events-label"
                className="min-w-0 space-y-2"
              >
                <p id="diagnostic-events-label" className="text-sm font-medium leading-5">
                  Eventos notificados
                </p>
                <div className="flex min-h-10 flex-wrap items-center gap-x-5 gap-y-2 py-2">
                  {(
                    [
                      ["opened", "Abertura"],
                      ["severity", "Mudança de gravidade"],
                      ["resolved", "Recuperação"],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key} className="flex items-center gap-2">
                      <Checkbox
                        id={"diagnostic-event-" + key}
                        checked={form.events[key]}
                        disabled={pending}
                        onCheckedChange={(checked) =>
                          update("events", { ...form.events, [key]: checked === true })
                        }
                      />
                      <label
                        htmlFor={"diagnostic-event-" + key}
                        className="cursor-pointer text-sm leading-5"
                      >
                        {label}
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card className="shadow-sm">
          <CardHeader className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <Webhook className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">Webhook personalizado</CardTitle>
              </div>
              {toggle(form.webhook.enabled, (v) => updateChannel("webhook", "enabled", v))}
            </div>
            <p className="min-h-8 text-xs text-muted-foreground">
              Integração HTTP com sistemas externos.
            </p>
          </CardHeader>
          <CardContent className="space-y-3 p-4 pt-0 text-sm">
            {expand("webhook")}
            {expanded === "webhook" && (
              <div className="space-y-3 border-t pt-3">
                <label>
                  URL HTTPS
                  <input
                    className={input}
                    type="url"
                    name="diagnostic-webhook-endpoint"
                    autoComplete="off"
                    spellCheck={false}
                    value={form.webhook.url}
                    onChange={(e) => updateChannel("webhook", "url", e.target.value)}
                    placeholder="https://..."
                  />
                </label>
                <div className="space-y-1">
                  <label htmlFor="diagnostic-webhook-method">Método</label>
                  <Select
                    value={form.webhook.method}
                    onValueChange={(v) => updateChannel("webhook", "method", v)}
                    disabled={pending}
                  >
                    <SelectTrigger id="diagnostic-webhook-method" className="h-10 bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="POST">POST</SelectItem>
                      <SelectItem value="PUT">PUT</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <label>
                  Headers personalizados (JSON)
                  <textarea
                    className={input}
                    rows={2}
                    placeholder={
                      form.webhook.headersConfigured
                        ? "Headers protegidos. Preencha para substituir."
                        : '{"Authorization":"Bearer ..."}'
                    }
                    value={headers}
                    onChange={(e) => setHeaders(e.target.value)}
                  />
                </label>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="diagnostic-clear-headers"
                    checked={clearHeaders}
                    disabled={pending}
                    onCheckedChange={(checked) => setClearHeaders(checked === true)}
                  />
                  <label htmlFor="diagnostic-clear-headers" className="cursor-pointer">
                    Limpar headers atuais
                  </label>
                </div>
                <label>
                  Corpo JSON ou texto com variáveis
                  <textarea
                    className={input}
                    rows={3}
                    value={form.webhook.template}
                    onChange={(e) => updateChannel("webhook", "template", e.target.value)}
                    placeholder={'{"evento":"{{event}}","incidente":"{{incident}}"}'}
                  />
                </label>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pending || !form.webhook.enabled}
                  onClick={() =>
                    action(
                      () => test({ data: { channel: "webhook" } }),
                      "Teste enviado ao webhook.",
                    )
                  }
                >
                  <Send className="mr-2 h-3 w-3" />
                  Testar configuração salva
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <Send className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">Telegram</CardTitle>
              </div>
              {toggle(form.telegram.enabled, (v) => updateChannel("telegram", "enabled", v))}
            </div>
            <p className="min-h-8 text-xs text-muted-foreground">
              Notificações por bot do Telegram.
            </p>
          </CardHeader>
          <CardContent className="space-y-3 p-4 pt-0 text-sm">
            {expand("telegram")}
            {expanded === "telegram" && (
              <div className="space-y-3 border-t pt-3">
                <label>
                  Token do bot
                  <input
                    className={input}
                    type="password"
                    name="diagnostic-telegram-bot-token"
                    autoComplete="new-password"
                    spellCheck={false}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder={
                      form.telegram.tokenConfigured
                        ? "Token protegido (preencha para trocar)"
                        : "Token do BotFather"
                    }
                  />
                </label>
                <label>
                  Chat IDs (um por linha)
                  <textarea
                    className={input}
                    rows={3}
                    value={form.telegram.chats}
                    onChange={(e) => updateChannel("telegram", "chats", e.target.value)}
                    placeholder="-100..."
                  />
                </label>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending || !form.telegram.enabled}
                  onClick={() =>
                    action(
                      () => test({ data: { channel: "telegram" } }),
                      "Teste enviado ao Telegram.",
                    )
                  }
                >
                  <Send className="mr-2 h-3 w-3" />
                  Testar configuração salva
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
        <Card className="shadow-sm">
          <CardHeader className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <MessageCircle className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">WhatsApp — Baileys</CardTitle>
              </div>
              {toggle(form.baileys.enabled, (v) => updateChannel("baileys", "enabled", v))}
            </div>
            <p className="min-h-8 text-xs text-muted-foreground">
              Sessão administrativa de WhatsApp.
            </p>
          </CardHeader>
          <CardContent className="space-y-3 p-4 pt-0 text-sm">
            {expand("baileys")}
            {expanded === "baileys" && (
              <div className="space-y-3 border-t pt-3">
                <p className="text-xs text-muted-foreground">
                  Vincule o WhatsApp mesmo com o canal inativo. O envio automático exige ativação e
                  salvamento.
                </p>
                <label>
                  Números destinatários (um por linha)
                  <textarea
                    className={input}
                    rows={3}
                    value={form.baileys.phones}
                    onChange={(e) => updateChannel("baileys", "phones", e.target.value)}
                    placeholder="5527999999999"
                  />
                </label>
                <p className="rounded-md border bg-muted/30 p-2">
                  Sessão administrativa:{" "}
                  {(
                    {
                      connected: "Conectada",
                      connecting: "Conectando",
                      qr_ready: "Aguardando leitura do QR Code",
                      disconnected: "Desconectada",
                    } as Record<string, string>
                  )[data?.baileysStatus?.status || "disconnected"] || "Indisponível"}{" "}
                  {data?.baileysStatus?.number && " · " + data.baileysStatus.number}
                </p>
                {data?.baileysStatus?.qrBase64 && (
                  <img
                    src={data.baileysStatus.qrBase64}
                    alt="QR Code de vinculação WhatsApp"
                    className="mx-auto w-52 rounded border bg-white p-2"
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      pending ||
                      ["connected", "connecting", "qr_ready"].includes(
                        data?.baileysStatus?.status || "",
                      )
                    }
                    onClick={() => action(() => connect(), "Conexão Baileys iniciada.")}
                  >
                    Gerar QR Code
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      pending ||
                      !data?.baileysStatus ||
                      data.baileysStatus.status === "disconnected"
                    }
                    onClick={() => action(() => disconnect(), "Sessão desconectada.")}
                  >
                    Desconectar
                  </Button>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending || !form.baileys.enabled}
                  onClick={() =>
                    action(
                      () => test({ data: { channel: "baileys" } }),
                      "Teste enviado ao WhatsApp.",
                    )
                  }
                >
                  <Send className="mr-2 h-3 w-3" />
                  Testar configuração salva
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3">
        <p className="text-sm text-muted-foreground">
          Salve as alterações antes de testar os canais.
        </p>
        <Button disabled={pending} onClick={persist}>
          {pending ? "Salvando..." : "Salvar configurações de diagnóstico"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Tokens e headers secretos não são devolvidos ao navegador. Testar usa as configurações já
        salvas, não alterações ainda não salvas. Envio real exige ação de teste ou incidentes
        confirmados com notificações habilitadas.
      </p>
    </section>
  );
}
