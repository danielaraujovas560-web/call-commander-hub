import { FieldHelp } from "@/components/field-help";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  Eye,
  KeyRound,
  Loader2,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  Plus,
  Pencil,
  Trash2,
  Plug,
  QrCode,
  Webhook,
  LogOut,
  Send,
  Smartphone,
  X,
} from "lucide-react";
import { useClienteContext } from "@/context/cliente-context";
import { useIsAdmin } from "@/hooks/use-role";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  ManagementDialogContent as DialogContent,
  ManagementDialogHeader as DialogHeader,
  ManagementDialogFooter as DialogFooter,
} from "@/components/ui/management-dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  listIntegracoes,
  getIntegracaoTemplate,
  createIntegracao,
  updateIntegracao,
  deleteIntegracao,
  conectarBaileysFn,
  statusBaileysFn,
  desconectarBaileysFn,
  testarBaileysFn,
  type IntegracoesItem,
  type IntegracaoProvider,
  type WebhookHeaderItem,
  type BaileysStatus,
} from "@/lib/integracoes.functions";

export const Route = createFileRoute("/_authenticated/cliente/integracoes")({
  head: () => ({ meta: [{ title: "Integrações — Cliente — Painel PABX" }] }),
  component: ClienteIntegracoes,
});

type FormState = {
  provider: IntegracaoProvider;
  nome: string;
  ativo: boolean;
  // Meta
  remetente: string;
  waba_id: string;
  template_nome: string;
  template_idioma: string;
  nome_empresa: string;
  access_token: string;
  // Baileys
  mensagem_template: string;
  // Webhook
  url: string;
  metodo: "POST" | "PUT" | "PATCH";
  headers: WebhookHeaderItem[];
  body_template: string;
};

const DEFAULT_BAILEYS_MSG =
  "Olá{{nome_cliente}}! Tentamos contato por ligação há pouco, mas não conseguimos falar com você. Como podemos ajudar?";

const DEFAULT_WEBHOOK_BODY = JSON.stringify(
  {
    origem: "{{origem}}",
    destino: "{{destino}}",
    status: "{{dialstatus}}",
    uniqueid: "{{uniqueid}}",
  },
  null,
  2,
);

function renderBaileysPreview(template: string) {
  return (template || "")
    .replace(/\{\{\s*nome_cliente\s*\}\}/g, " Daniel")
    .replace(/\{\{\s*origem\s*\}\}/g, "27999998888")
    .replace(/\{\{\s*destino\s*\}\}/g, "08001234567")
    .replace(/\{\{\s*fila\s*\}\}/g, "Comercial")
    .replace(/\{\{\s*dialstatus\s*\}\}/g, "NOANSWER")
    .replace(/\{\{\s*data\s*\}\}/g, "01/12/2026")
    .replace(/\{\{\s*hora\s*\}\}/g, "16:45");
}

function WhatsAppBubblePreview({
  mensagem,
  emptyText = "Digite a mensagem acima para visualizar…",
}: {
  mensagem: string;
  emptyText?: string;
}) {
  const textoRenderizado = renderBaileysPreview(mensagem);

  return (
    <div className="rounded-xl bg-[#e7f0e4] p-3.5">
      <div className="ml-auto max-w-[92%] space-y-1.5 rounded-lg rounded-tr-none bg-white p-3 text-sm text-slate-800 shadow-sm">
        {textoRenderizado.trim() ? (
          <p className="whitespace-pre-wrap break-words leading-relaxed">{textoRenderizado}</p>
        ) : (
          <p className="italic text-slate-400">{emptyText}</p>
        )}
        <div className="flex items-center justify-end gap-1 text-[11px] text-slate-400">
          <span>16:45</span>
          <span className="font-semibold text-sky-500">✓✓</span>
        </div>
      </div>
    </div>
  );
}

const initialForm = (): FormState => ({
  provider: "baileys",
  nome: "",
  ativo: true,
  remetente: "",
  waba_id: "",
  template_nome: "chamada_perdida_retorno",
  template_idioma: "pt_BR",
  nome_empresa: "",
  access_token: "",
  mensagem_template: DEFAULT_BAILEYS_MSG,
  url: "",
  metodo: "POST",
  headers: [{ key: "Authorization", value: "" }],
  body_template: DEFAULT_WEBHOOK_BODY,
});

function formFromItem(item: IntegracoesItem): FormState {
  return {
    provider: item.provider ?? item.provedor ?? "meta",
    nome: item.nome ?? "",
    ativo: Boolean(item.ativo),
    remetente: String(item.remetente ?? ""),
    waba_id: String(item.waba_id ?? ""),
    template_nome: item.template_nome ?? "chamada_perdida_retorno",
    template_idioma: item.template_idioma ?? "pt_BR",
    nome_empresa: item.nome_empresa ?? "",
    access_token: "",
    mensagem_template: item.mensagem_template ?? DEFAULT_BAILEYS_MSG,
    url: item.url ?? "",
    metodo: item.metodo ?? "POST",
    headers:
      Array.isArray(item.headers) && item.headers.length > 0
        ? item.headers
        : [{ key: "", value: "" }],
    body_template: item.body_template ?? DEFAULT_WEBHOOK_BODY,
  };
}

function BaileysQrCard({ integracaoId, tenantId }: { integracaoId: number; tenantId: number }) {
  const qc = useQueryClient();
  const conectarFn = useServerFn(conectarBaileysFn);
  const statusFn = useServerFn(statusBaileysFn);
  const desconectarFn = useServerFn(desconectarBaileysFn);
  const testarFn = useServerFn(testarBaileysFn);

  const [state, setState] = useState<BaileysStatus>({
    status: "disconnected",
    qrBase64: null,
    numero: null,
    nome: null,
  });
  const [loading, setLoading] = useState(false);
  const [telefoneTeste, setTelefoneTeste] = useState("");
  const [enviandoTeste, setEnviandoTeste] = useState(false);

  useEffect(() => {
    if (!integracaoId || !tenantId) return;
    statusFn({ data: { id: integracaoId, tenant_id: tenantId } })
      .then(setState)
      .catch(() => {});
  }, [integracaoId, tenantId, statusFn]);

  useEffect(() => {
    if (state.status !== "connecting" && state.status !== "qr_ready") return;

    const timer = setInterval(async () => {
      try {
        const updated = await statusFn({ data: { id: integracaoId, tenant_id: tenantId } });
        setState(updated);
        if (updated.status === "connected") {
          toast.success(`WhatsApp conectado (${updated.numero || "OK"})!`);
          void qc.invalidateQueries({ queryKey: ["integracoes", tenantId] });
        }
      } catch {
        // O próximo polling tenta obter o status novamente.
      }
    }, 2500);

    return () => clearInterval(timer);
  }, [state.status, integracaoId, tenantId, statusFn, qc]);

  async function handleConectar() {
    setLoading(true);
    try {
      const res = await conectarFn({ data: { id: integracaoId, tenant_id: tenantId } });
      setState(res);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Erro ao gerar QR Code");
    } finally {
      setLoading(false);
    }
  }

  async function handleDesconectar() {
    setLoading(true);
    try {
      const res = await desconectarFn({ data: { id: integracaoId, tenant_id: tenantId } });
      setState(res);
      toast.info("Sessão WhatsApp desconectada.");
      void qc.invalidateQueries({ queryKey: ["integracoes", tenantId] });
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Erro ao desconectar");
    } finally {
      setLoading(false);
    }
  }

  async function handleTestar() {
    if (!telefoneTeste.trim()) return;
    setEnviandoTeste(true);
    try {
      await testarFn({
        data: { id: integracaoId, tenant_id: tenantId, telefone: telefoneTeste },
      });
      toast.success("Mensagem de teste enviada!");
      setTelefoneTeste("");
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Falha no envio de teste");
    } finally {
      setEnviandoTeste(false);
    }
  }

  return (
    <div className="space-y-4 rounded-lg border bg-muted/30 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-emerald-600" />
          <span className="text-sm font-medium">Conexão WhatsApp (QR Code)</span>
        </div>

        {state.status === "connected" && (
          <Badge className="bg-emerald-600 hover:bg-emerald-600">
            <CheckCircle2 className="mr-1 h-3 w-3" /> Conectado
          </Badge>
        )}
        {(state.status === "connecting" || state.status === "qr_ready") && (
          <Badge variant="secondary">Aguardando leitura</Badge>
        )}
        {state.status === "disconnected" && <Badge variant="outline">Desconectado</Badge>}
      </div>

      {state.status === "disconnected" && (
        <div className="flex flex-col items-center justify-center space-y-3 py-4 text-center">
          <p className="max-w-xs text-xs text-muted-foreground">
            Gere um QR Code para vincular um número de WhatsApp diretamente a esta integração.
          </p>
          <Button type="button" onClick={handleConectar} disabled={loading}>
            <QrCode className="mr-2 h-4 w-4" />
            {loading ? "Iniciando…" : "Gerar QR Code"}
          </Button>
        </div>
      )}

      {(state.status === "connecting" || state.status === "qr_ready") && (
        <div className="flex flex-col items-center justify-center space-y-3 py-3">
          {state.qrBase64 ? (
            <div className="rounded-xl border bg-white p-3 shadow-sm">
              <img src={state.qrBase64} alt="QR Code WhatsApp" className="h-56 w-56" />
            </div>
          ) : (
            <div className="flex h-56 w-56 items-center justify-center rounded-xl border bg-background">
              <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          )}
          <p className="text-center text-xs text-muted-foreground">
            Abra o WhatsApp no celular &gt; <strong>Dispositivos conectados</strong> &gt;{" "}
            <strong>Conectar dispositivo</strong>
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={handleDesconectar}>
            Cancelar
          </Button>
        </div>
      )}

      {state.status === "connected" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-md border bg-background p-3">
            <div className="text-sm">
              <p className="font-medium">{state.nome || "WhatsApp Vinculado"}</p>
              <p className="text-xs text-muted-foreground">+{state.numero}</p>
            </div>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleDesconectar}
              disabled={loading}
            >
              <LogOut className="mr-1 h-4 w-4" /> Desconectar
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Enviar mensagem de teste</Label>
            <div className="flex gap-2">
              <Input
                placeholder="DDD + Número (ex: 27999999999)"
                value={telefoneTeste}
                onChange={(e) => setTelefoneTeste(e.target.value)}
              />
              <Button
                type="button"
                variant="secondary"
                onClick={handleTestar}
                disabled={enviandoTeste || !telefoneTeste.trim()}
              >
                <Send className="mr-1 h-4 w-4" />
                {enviandoTeste ? "Enviando…" : "Testar"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ItemDialog({
  open,
  onOpenChange,
  item,
  tenantId,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  item: IntegracoesItem | null;
  tenantId: number;
}) {
  const qc = useQueryClient();
  const createFn = useServerFn(createIntegracao);
  const updateFn = useServerFn(updateIntegracao);
  const [form, setForm] = useState<FormState>(initialForm);
  const [activeItem, setActiveItem] = useState<IntegracoesItem | null>(item);
  const editing = activeItem !== null;
  const keepToken = activeItem?.provider === "meta" && activeItem.credencial_configurada;

  useEffect(() => {
    if (open) {
      setActiveItem(item);
      setForm(item ? formFromItem(item) : initialForm());
    }
  }, [open, item]);

  const mutation = useMutation({
    mutationFn: () => {
      if (form.provider === "meta") {
        const payload = {
          provider: "meta" as const,
          nome: form.nome.trim() || `Meta Oficial - ${form.nome_empresa.trim()}`,
          remetente: form.remetente,
          waba_id: form.waba_id,
          template_nome: form.template_nome,
          template_idioma: form.template_idioma,
          nome_empresa: form.nome_empresa,
          ativo: form.ativo,
          ...(form.access_token.trim() ? { access_token: form.access_token.trim() } : {}),
        };
        return activeItem
          ? updateFn({ data: { ...payload, id: activeItem.id, tenant_id: tenantId } })
          : createFn({
              data: { ...payload, access_token: form.access_token.trim(), tenant_id: tenantId },
            });
      }

      if (form.provider === "baileys") {
        const payload = {
          provider: "baileys" as const,
          nome: form.nome.trim(),
          mensagem_template: form.mensagem_template.trim(),
          ativo: form.ativo,
        };
        return activeItem
          ? updateFn({ data: { ...payload, id: activeItem.id, tenant_id: tenantId } })
          : createFn({ data: { ...payload, tenant_id: tenantId } });
      }

      const payload = {
        provider: "webhook" as const,
        nome: form.nome.trim(),
        url: form.url.trim(),
        metodo: form.metodo,
        headers: form.headers.filter((h) => h.key.trim() !== ""),
        body_template: form.body_template.trim(),
        ativo: form.ativo,
      };
      return activeItem
        ? updateFn({ data: { ...payload, id: activeItem.id, tenant_id: tenantId } })
        : createFn({ data: { ...payload, tenant_id: tenantId } });
    },
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ["integracoes", tenantId] });
      if (res.cleanupPending)
        toast.warning("Integração salva. Encerramento do Baileys não confirmado.");
      else toast.success(editing ? "Integração atualizada" : "Integração criada");

      // Se acabou de criar um Baileys, mantém o modal aberto e libera o QR Code imediatamente
      if (!editing && form.provider === "baileys" && res?.integracao) {
        setActiveItem(res.integracao);
        return;
      }

      onOpenChange(false);
      setForm(initialForm());
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }));
  };

  const valid =
    form.provider === "meta"
      ? /^\d{5,30}$/.test(form.remetente) &&
        /^\d{5,32}$/.test(form.waba_id) &&
        form.nome_empresa.trim().length > 0 &&
        form.nome_empresa.trim().length <= 120 &&
        /^[a-zA-Z0-9_]{1,100}$/.test(form.template_nome) &&
        /^[a-z]{2}_[A-Z]{2}$/.test(form.template_idioma) &&
        (keepToken || form.access_token.trim().length > 0)
      : form.provider === "baileys"
        ? form.nome.trim().length > 0 && form.mensagem_template.trim().length > 0
        : form.nome.trim().length > 0 &&
          /^https?:\/\/.+/i.test(form.url.trim()) &&
          form.body_template.trim().length > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!mutation.isPending) onOpenChange(value);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "Editar integração" : "Nova integração"}</DialogTitle>
          <DialogDescription>
            Escolha o canal de disparo para fallback de chamadas não atendidas.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) mutation.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label>Tipo de integração *</Label>
            <Select
              value={form.provider}
              onValueChange={(v) => update("provider", v as IntegracaoProvider)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="baileys">WhatsApp QR Code (Baileys)</SelectItem>
                <SelectItem value="meta">WhatsApp API Oficial (Meta Cloud API)</SelectItem>
                <SelectItem value="webhook">Webhook Personalizado (HTTP)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {form.provider !== "meta" && (
            <div className="space-y-1.5">
              <Label htmlFor="integracao-nome">Nome identificador *</Label>
              <Input
                id="integracao-nome"
                value={form.nome}
                onChange={(e) => update("nome", e.target.value)}
                placeholder={
                  form.provider === "baileys"
                    ? "Ex.: WhatsApp Comercial"
                    : "Ex.: Webhook CRM / Evolution"
                }
                maxLength={100}
                required
              />
            </div>
          )}

          {/* ================= BAILEYS ================= */}
          {form.provider === "baileys" && (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="baileys-msg">Mensagem de fallback *</Label>
                  <FieldHelp text="Variáveis disponíveis: {{nome_cliente}}, {{origem}}, {{destino}}, {{fila}}, {{dialstatus}}." />
                </div>
                <Textarea
                  id="baileys-msg"
                  rows={3}
                  value={form.mensagem_template}
                  onChange={(e) => update("mensagem_template", e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Prévia de como chega no WhatsApp do cliente
                </Label>
                <WhatsAppBubblePreview mensagem={form.mensagem_template} />
              </div>

              {activeItem ? (
                <BaileysQrCard integracaoId={activeItem.id} tenantId={tenantId} />
              ) : (
                <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                  Clique em <strong>Criar integração</strong> abaixo para liberar o QR Code de
                  pareamento.
                </div>
              )}
            </>
          )}

          {/* ================= META OFICIAL ================= */}
          {form.provider === "meta" && (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="integracao-empresa">Nome da empresa *</Label>
                  <FieldHelp text="Nome exibido no painel e utilizado como variável da mensagem de retorno." />
                </div>
                <Input
                  id="integracao-empresa"
                  value={form.nome_empresa}
                  onChange={(event) => update("nome_empresa", event.target.value)}
                  maxLength={120}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="integracao-remetente">Phone Number ID (Meta) *</Label>
                  <FieldHelp text="Identificador do número de envio na Meta Cloud API. Não é o número de telefone." />
                </div>
                <Input
                  id="integracao-remetente"
                  inputMode="numeric"
                  value={form.remetente}
                  onChange={(event) => update("remetente", event.target.value.replace(/\D/g, ""))}
                  placeholder="Ex.: 123456789012345"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="integracao-waba">WABA ID (WhatsApp Business Account) *</Label>
                  <FieldHelp text="É diferente do Phone Number ID. Usado para consultar templates na Meta." />
                </div>
                <Input
                  id="integracao-waba"
                  inputMode="numeric"
                  value={form.waba_id}
                  onChange={(event) => update("waba_id", event.target.value.replace(/\D/g, ""))}
                  placeholder="ID da conta WhatsApp Business"
                  required
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="integracao-template">Nome do template *</Label>
                  <Input
                    id="integracao-template"
                    value={form.template_nome}
                    onChange={(event) => update("template_nome", event.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="integracao-idioma">Idioma *</Label>
                  <Input
                    id="integracao-idioma"
                    value={form.template_idioma}
                    onChange={(event) => update("template_idioma", event.target.value)}
                    placeholder="pt_BR"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="integracao-token">
                    Access Token {keepToken ? "(opcional na edição)" : "*"}
                  </Label>
                  <FieldHelp
                    text={
                      keepToken
                        ? "Deixe vazio para manter o token criptografado atual."
                        : "Token de acesso da Meta. Será criptografado no servidor."
                    }
                  />
                </div>
                <Input
                  id="integracao-token"
                  type="password"
                  autoComplete="new-password"
                  value={form.access_token}
                  onChange={(event) => update("access_token", event.target.value)}
                  placeholder={keepToken ? "Vazio = manter token atual" : "Cole o token da Meta"}
                  required={!keepToken}
                />
              </div>
            </>
          )}

          {/* ================= WEBHOOK PERSONALIZADO ================= */}
          {form.provider === "webhook" && (
            <>
              <div className="grid gap-2 sm:grid-cols-[110px_1fr]">
                <div className="space-y-1.5">
                  <Label>Método</Label>
                  <Select
                    value={form.metodo}
                    onValueChange={(v) => update("metodo", v as "POST" | "PUT" | "PATCH")}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="POST">POST</SelectItem>
                      <SelectItem value="PUT">PUT</SelectItem>
                      <SelectItem value="PATCH">PATCH</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="webhook-url">URL de destino *</Label>
                  <Input
                    id="webhook-url"
                    value={form.url}
                    onChange={(e) => update("url", e.target.value)}
                    placeholder="https://api.seudominio.com/webhook"
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Cabeçalhos HTTP (Headers)</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => update("headers", [...form.headers, { key: "", value: "" }])}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar
                  </Button>
                </div>
                <div className="space-y-2">
                  {form.headers.map((header, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        placeholder="Chave (ex: Authorization)"
                        value={header.key}
                        onChange={(e) => {
                          const next = [...form.headers];
                          next[idx] = { ...next[idx], key: e.target.value };
                          update("headers", next);
                        }}
                      />
                      <Input
                        placeholder="Valor (ex: Bearer token...)"
                        value={header.value}
                        onChange={(e) => {
                          const next = [...form.headers];
                          next[idx] = { ...next[idx], value: e.target.value };
                          update("headers", next);
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          update(
                            "headers",
                            form.headers.filter((_, i) => i !== idx),
                          )
                        }
                      >
                        <X className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="webhook-body">Payload JSON *</Label>
                  <FieldHelp text="Variáveis: {{origem}}, {{destino}}, {{dialstatus}}, {{uniqueid}}." />
                </div>
                <Textarea
                  id="webhook-body"
                  rows={5}
                  className="font-mono text-xs"
                  value={form.body_template}
                  onChange={(e) => update("body_template", e.target.value)}
                  required
                />
              </div>
            </>
          )}

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={form.ativo}
              onChange={(event) => update("ativo", event.target.checked)}
            />
            Integração ativa
          </label>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => onOpenChange(false)}
            >
              {editing && form.provider === "baileys" ? "Fechar" : "Cancelar"}
            </Button>
            <Button type="submit" disabled={!valid || mutation.isPending}>
              {mutation.isPending
                ? "Salvando…"
                : editing
                  ? "Salvar alterações"
                  : "Criar integração"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TemplatePreviewDialog({
  open,
  onOpenChange,
  item,
  tenantId,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  item: IntegracoesItem | null;
  tenantId: number;
}) {
  const provider = item?.provider ?? item?.provedor;
  const isBaileys = provider === "baileys";

  const templateFn = useServerFn(getIntegracaoTemplate);
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["integracao-template", tenantId, item?.id],
    queryFn: () => templateFn({ data: { tenant_id: tenantId, id: item!.id } }),
    enabled: open && !!tenantId && !!item && provider === "meta",
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const template = data?.template;
  const components = template?.components ?? [];
  const nomeEmpresa = data?.integracao?.nome_empresa ?? item?.nome_empresa ?? "";
  const preencher = (value: string | null | undefined) =>
    (value ?? "").replace(/\{\{\s*1\s*\}\}/g, nomeEmpresa);
  const header = components.find((c) => c.type === "HEADER");
  const body = components.find((c) => c.type === "BODY");
  const footer = components.find((c) => c.type === "FOOTER");
  const buttons = components.find((c) => c.type === "BUTTONS")?.buttons ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isBaileys ? "Prévia da mensagem WhatsApp" : "Prévia do template WhatsApp"}
          </DialogTitle>
          <DialogDescription>
            {isBaileys
              ? `Simulação de como o cliente recebe a mensagem de ${item?.nome ?? "esta integração"}.`
              : `Conteúdo consultado diretamente na Meta para ${item?.nome_empresa ?? "esta integração"}.`}
          </DialogDescription>
        </DialogHeader>

        {isBaileys ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={item?.ativo ? "default" : "secondary"}>
                {item?.ativo ? "Ativa" : "Inativa"}
              </Badge>
              <Badge variant="outline">WhatsApp QR Code (Baileys)</Badge>
            </div>
            <WhatsAppBubblePreview
              mensagem={item?.mensagem_template ?? ""}
              emptyText="Nenhuma mensagem configurada."
            />
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>Fechar</Button>
            </DialogFooter>
          </div>
        ) : isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" /> Consultando template na Meta…
          </div>
        ) : error ? (
          <div className="space-y-3 py-8 text-center">
            <p className="text-sm text-destructive">{(error as Error).message}</p>
            <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
              <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
              Tentar novamente
            </Button>
          </div>
        ) : template ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={template.status === "APPROVED" ? "default" : "secondary"}>
                {template.status}
              </Badge>
              <Badge variant="outline">{template.language}</Badge>
              <Badge variant="outline">{template.category}</Badge>
            </div>
            <div className="rounded-xl bg-[#e7f0e4] p-4">
              <div className="ml-auto max-w-[95%] space-y-2 rounded-lg bg-white p-3 text-sm text-slate-800 shadow-sm">
                {header?.text && (
                  <p className="whitespace-pre-wrap font-semibold">{preencher(header.text)}</p>
                )}
                {body?.text ? (
                  <p className="whitespace-pre-wrap break-words">{preencher(body.text)}</p>
                ) : (
                  <p className="italic text-slate-500">Este template não possui corpo de texto.</p>
                )}
                {footer?.text && (
                  <p className="border-t pt-2 text-xs text-slate-500">{preencher(footer.text)}</p>
                )}
              </div>
              {buttons.length > 0 && (
                <div className="ml-auto mt-2 max-w-[95%] space-y-1">
                  {buttons.map((button, index) => (
                    <div
                      key={`${button.type}-${index}`}
                      className="rounded-md bg-white px-3 py-2 text-center text-sm font-medium text-emerald-700"
                    >
                      {button.text ?? button.type}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
                <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
                Atualizar da Meta
              </Button>
              <Button onClick={() => onOpenChange(false)}>Fechar</Button>
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function getProviderLabel(provider: IntegracaoProvider) {
  if (provider === "baileys") return "WhatsApp QR Code (Baileys)";
  if (provider === "webhook") return "Webhook Personalizado";
  return "WhatsApp · Meta Cloud API";
}

function ClienteIntegracoes() {
  const { tenantId } = useClienteContext();
  const { isAdmin } = useIsAdmin();
  const qc = useQueryClient();
  const [busca, setBusca] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<IntegracoesItem | null>(null);
  const [deleting, setDeleting] = useState<IntegracoesItem | null>(null);
  const [previewItem, setPreviewItem] = useState<IntegracoesItem | null>(null);

  const listFn = useServerFn(listIntegracoes);
  const deleteFn = useServerFn(deleteIntegracao);
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["integracoes", tenantId],
    queryFn: () => listFn({ data: { tenant_id: tenantId } }),
    enabled: !!tenantId,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteFn({ data: { id, tenant_id: tenantId } }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ["integracoes", tenantId] });
      if (res.cleanupPending)
        toast.warning("Integração excluída. Encerramento do Baileys não confirmado.");
      else toast.success("Integração excluída");
      setDeleting(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const integracoes: IntegracoesItem[] = data?.integracoes ?? [];
  const termo = busca.trim().toLowerCase();
  const filtered = integracoes.filter(
    (item) =>
      !termo ||
      (item.nome ?? "").toLowerCase().includes(termo) ||
      (item.nome_empresa ?? "").toLowerCase().includes(termo) ||
      (item.provider ?? "").toLowerCase().includes(termo) ||
      String(item.remetente ?? "").includes(termo) ||
      String(item.numero_conectado ?? "").includes(termo) ||
      (item.url ?? "").toLowerCase().includes(termo) ||
      (item.dids ?? []).some((did) => did.includes(termo)),
  );
  const totalAtivas = integracoes.filter((item) => Boolean(item.ativo)).length;
  const totalDids = new Set(integracoes.flatMap((item) => item.dids ?? [])).size;

  const refresh = async () => {
    const result = await refetch();
    toast[result.isError ? "error" : "success"](
      result.isError ? "Erro ao atualizar integrações" : "Integrações atualizadas",
    );
  };

  return (
    <div className="space-y-4 p-2 md:p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold">
            <Plug className="h-6 w-6" /> Integrações
          </h1>
          <p className="text-sm text-muted-foreground">
            Canais de WhatsApp (Oficial ou QR Code) e Webhooks vinculados aos DIDs.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Atualizar integrações"
            title="Atualizar integrações"
            onClick={() => void refresh()}
            disabled={!tenantId || isFetching}
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
          </Button>
          {isAdmin && (
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              disabled={!tenantId}
            >
              <Plus className="mr-2 h-4 w-4" /> Nova integração
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="flex justify-between p-4 pt-6">
            <div>
              <p className="text-sm text-muted-foreground">Integrações</p>
              <p className="text-3xl font-bold">{integracoes.length}</p>
            </div>
            <MessageCircle className="h-8 w-8 text-muted-foreground" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex justify-between p-4 pt-6">
            <div>
              <p className="text-sm text-muted-foreground">Ativas</p>
              <p className="text-3xl font-bold">{totalAtivas}</p>
            </div>
            <CheckCircle2 className="h-8 w-8 text-green-600" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex justify-between p-4 pt-6">
            <div>
              <p className="text-sm text-muted-foreground">DIDs vinculados</p>
              <p className="text-3xl font-bold">{totalDids}</p>
            </div>
            <Phone className="h-8 w-8 text-muted-foreground" />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="p-4">
          <div className="flex flex-wrap justify-between gap-3">
            <div>
              <CardTitle>Canais cadastrados</CardTitle>
              <CardDescription>Integrações disponíveis para seleção no Roteamento.</CardDescription>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={busca}
                onChange={(event) => setBusca(event.target.value)}
                placeholder="Nome, número, DID, URL…"
                className="pl-9"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3 p-4">
          {!tenantId ? (
            <p className="py-12 text-center text-muted-foreground">
              Aguardando identificação do cliente…
            </p>
          ) : isLoading ? (
            <div className="flex justify-center gap-2 py-12 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" /> Carregando…
            </div>
          ) : error ? (
            <div className="py-10 text-center">
              <p className="text-destructive">
                Falha ao listar integrações: {(error as Error).message}
              </p>
              <Button variant="outline" className="mt-3" onClick={() => void refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              {busca ? "Nenhum resultado." : "Nenhuma integração cadastrada."}
            </p>
          ) : (
            filtered.map((item) => {
              const prov = item.provider ?? item.provedor;
              return (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-xl border bg-card transition-colors hover:border-border/90 hover:shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-4 py-3 sm:px-5">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-background">
                        {prov === "webhook" ? (
                          <Webhook className="h-5 w-5 text-blue-600" />
                        ) : prov === "baileys" ? (
                          <QrCode className="h-5 w-5 text-emerald-600" />
                        ) : (
                          <MessageCircle className="h-5 w-5 text-green-600" />
                        )}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="break-words text-sm font-semibold sm:text-base">
                            {item.nome || item.nome_empresa || `Integração #${item.id}`}
                          </h3>
                          <Badge variant={item.ativo ? "default" : "secondary"}>
                            {item.ativo ? "Ativa" : "Inativa"}
                          </Badge>
                          {prov === "baileys" && (
                            <Badge
                              variant={item.baileys_status === "connected" ? "default" : "outline"}
                              className={
                                item.baileys_status === "connected"
                                  ? "bg-emerald-600 hover:bg-emerald-600"
                                  : ""
                              }
                            >
                              {item.baileys_status === "connected"
                                ? `Pareado (+${item.numero_conectado})`
                                : "Aguardando QR Code"}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          #{item.id} · {getProviderLabel(prov)}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {(prov === "meta" || prov === "baileys") && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Visualizar mensagem"
                          title={
                            prov === "meta"
                              ? "Visualizar template Meta"
                              : "Visualizar mensagem WhatsApp"
                          }
                          onClick={() => setPreviewItem(item)}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      )}
                      {isAdmin && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Editar integração"
                            title={
                              prov === "baileys" ? "Configurar / Ler QR Code" : "Editar integração"
                            }
                            onClick={() => {
                              setEditing(item);
                              setFormOpen(true);
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Excluir integração"
                            title="Excluir integração"
                            onClick={() => setDeleting(item)}
                            disabled={(item.total_dids ?? (item.dids ?? []).length) > 0}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Detalhes específicos por provedor */}
                  {prov === "meta" && (
                    <div className="grid gap-x-6 gap-y-4 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs text-muted-foreground">Phone Number ID</p>
                        <p className="break-all font-mono text-sm font-medium">
                          {item.remetente || "—"}
                        </p>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs text-muted-foreground">WABA ID</p>
                        <p className="break-all font-mono text-sm font-medium">
                          {item.waba_id || "—"}
                        </p>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs text-muted-foreground">Template</p>
                        <p className="break-all text-sm font-medium">{item.template_nome || "—"}</p>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs text-muted-foreground">Idioma</p>
                        <p className="text-sm font-medium">{item.template_idioma || "—"}</p>
                      </div>
                    </div>
                  )}

                  {prov === "baileys" && (
                    <div className="grid gap-x-6 gap-y-3 px-4 py-4 sm:grid-cols-2 sm:px-5">
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs text-muted-foreground">Número conectado</p>
                        <p className="font-mono text-sm font-medium">
                          {item.numero_conectado
                            ? `+${item.numero_conectado} (${item.nome_perfil || "WhatsApp"})`
                            : "Não pareado — clique em editar para ler o QR Code"}
                        </p>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs text-muted-foreground">Mensagem de fallback</p>
                        <p className="truncate text-sm text-muted-foreground">
                          {item.mensagem_template || "—"}
                        </p>
                      </div>
                    </div>
                  )}

                  {prov === "webhook" && (
                    <div className="grid gap-x-6 gap-y-3 px-4 py-4 sm:grid-cols-2 sm:px-5">
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs text-muted-foreground">Endpoint ({item.metodo})</p>
                        <p className="truncate font-mono text-sm font-medium">{item.url || "—"}</p>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs text-muted-foreground">Cabeçalhos configurados</p>
                        <p className="text-sm font-medium">
                          {item.headers?.length ? `${item.headers.length} header(s)` : "Nenhum"}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t px-4 py-3 sm:px-5">
                    {prov === "meta" && (
                      <>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          {item.credencial_configurada ? (
                            <KeyRound className="h-4 w-4 text-green-600" />
                          ) : (
                            <ShieldAlert className="h-4 w-4 text-amber-600" />
                          )}
                          <span>
                            {item.credencial_configurada
                              ? "Token configurado"
                              : "Token não configurado"}
                          </span>
                        </div>
                        <div className="hidden h-4 w-px bg-border sm:block" />
                      </>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        DIDs ({item.total_dids ?? (item.dids ?? []).length}):
                      </span>
                      {(item.dids ?? []).length > 0 ? (
                        item.dids.map((did) => (
                          <Badge
                            key={did}
                            variant="outline"
                            className="gap-1 font-mono font-normal"
                          >
                            <Phone className="h-3 w-3" />
                            {did}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-xs text-muted-foreground">Nenhum vinculado</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {tenantId !== undefined && tenantId > 0 && (
        <>
          <ItemDialog
            open={formOpen}
            onOpenChange={setFormOpen}
            item={editing}
            tenantId={tenantId}
          />
          <TemplatePreviewDialog
            open={previewItem !== null}
            onOpenChange={(value) => {
              if (!value) setPreviewItem(null);
            }}
            item={previewItem}
            tenantId={tenantId}
          />
        </>
      )}

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(value) => {
          if (!value && !deleteMutation.isPending) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir integração?</AlertDialogTitle>
            <AlertDialogDescription>
              Essa ação exclui a integração <strong>{deleting?.nome}</strong>. Não poderá ser
              desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending || Boolean(deleting?.total_dids)}
              onClick={(event) => {
                event.preventDefault();
                if (deleting) deleteMutation.mutate(deleting.id);
              }}
            >
              {deleteMutation.isPending ? "Excluindo…" : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
