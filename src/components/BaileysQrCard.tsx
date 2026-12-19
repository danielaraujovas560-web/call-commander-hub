import { useEffect, useState } from "react";
import { QrCode, RefreshCw, LogOut, CheckCircle2, Send, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  conectarBaileysFn,
  statusBaileysFn,
  desconectarBaileysFn,
  testarBaileysFn,
  type BaileysStatus,
} from "@/lib/integracoes.functions";

interface BaileysQrCardProps {
  integracaoId: number;
}

export function BaileysQrCard({ integracaoId }: BaileysQrCardProps) {
  const [state, setState] = useState<BaileysStatus>({
    status: "disconnected",
    qrBase64: null,
    numero: null,
    nome: null,
  });
  const [loading, setLoading] = useState(false);
  const [telefoneTeste, setTelefoneTeste] = useState("");
  const [enviandoTeste, setEnviandoTeste] = useState(false);

  // Carrega status inicial ao abrir o modal/card
  useEffect(() => {
    if (!integracaoId) return;
    statusBaileysFn({ data: { integracaoId } })
      .then(setState)
      .catch(() => {});
  }, [integracaoId]);

  // Polling enquanto aguarda leitura do QR Code
  useEffect(() => {
    if (state.status !== "connecting" && state.status !== "qr_ready") return;

    const timer = setInterval(async () => {
      try {
        const updated = await statusBaileysFn({ data: { integracaoId } });
        setState(updated);
        if (updated.status === "connected") {
          toast.success(`WhatsApp conectado (${updated.numero || "OK"})!`);
        }
      } catch {
        // O próximo polling tenta obter o status novamente.
      }
    }, 2500);

    return () => clearInterval(timer);
  }, [state.status, integracaoId]);

  async function handleConectar() {
    setLoading(true);
    try {
      const res = await conectarBaileysFn({ data: { integracaoId } });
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
      const res = await desconectarBaileysFn({ data: { integracaoId } });
      setState(res);
      toast.info("Sessão WhatsApp desconectada.");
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
      await testarBaileysFn({ data: { integracaoId, telefone: telefoneTeste } });
      toast.success("Mensagem de teste enviada!");
      setTelefoneTeste("");
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Falha no envio de teste");
    } finally {
      setEnviandoTeste(false);
    }
  }

  return (
    <div className="rounded-lg border p-4 space-y-4 bg-muted/30">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-emerald-600" />
          <span className="font-medium text-sm">Conexão WhatsApp (QR Code)</span>
        </div>

        {state.status === "connected" && (
          <Badge className="bg-emerald-600 hover:bg-emerald-600">
            <CheckCircle2 className="h-3 w-3 mr-1" /> Conectado
          </Badge>
        )}
        {(state.status === "connecting" || state.status === "qr_ready") && (
          <Badge variant="secondary">Aguardando leitura</Badge>
        )}
        {state.status === "disconnected" && <Badge variant="outline">Desconectado</Badge>}
      </div>

      {state.status === "disconnected" && (
        <div className="flex flex-col items-center justify-center py-6 text-center space-y-3">
          <p className="text-xs text-muted-foreground max-w-xs">
            Gere um QR Code para vincular um número de WhatsApp diretamente a esta integração.
          </p>
          <Button type="button" onClick={handleConectar} disabled={loading}>
            <QrCode className="h-4 w-4 mr-2" />
            {loading ? "Iniciando..." : "Gerar QR Code"}
          </Button>
        </div>
      )}

      {(state.status === "connecting" || state.status === "qr_ready") && (
        <div className="flex flex-col items-center justify-center py-4 space-y-3">
          {state.qrBase64 ? (
            <div className="p-3 bg-white rounded-xl border shadow-sm">
              <img src={state.qrBase64} alt="QR Code WhatsApp" className="w-56 h-56" />
            </div>
          ) : (
            <div className="w-56 h-56 flex items-center justify-center border rounded-xl bg-background">
              <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Abra o WhatsApp no celular &gt; <strong>Dispositivos conectados</strong> &gt;{" "}
            <strong>Conectar dispositivo</strong>
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={handleDesconectar}>
            Cancelar
          </Button>
        </div>
      )}

      {state.status === "connected" && (
        <div className="space-y-4">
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
              <LogOut className="h-4 w-4 mr-1" /> Desconectar
            </Button>
          </div>

          <div className="flex gap-2">
            <Input
              placeholder="DDD + Número para teste (ex: 27999999999)"
              value={telefoneTeste}
              onChange={(e) => setTelefoneTeste(e.target.value)}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={handleTestar}
              disabled={enviandoTeste || !telefoneTeste.trim()}
            >
              <Send className="h-4 w-4 mr-1" />
              {enviandoTeste ? "Enviando..." : "Testar"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
