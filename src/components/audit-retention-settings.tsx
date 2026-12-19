import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ClipboardList } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { getAuditRetention, saveAuditRetention } from "@/lib/admin-audit.functions";
export function AuditRetentionSettings() {
  const get = useServerFn(getAuditRetention),
    save = useServerFn(saveAuditRetention),
    qc = useQueryClient();
  const q = useQuery({
    queryKey: ["audit-retention"],
    queryFn: () => get(),
    refetchInterval: 30000,
  });
  const [draft, setDraft] = useState<number | null>(null),
    [confirmed, setConfirmed] = useState(false);
  const days = draft ?? q.data?.days ?? 0;
  const mutation = useMutation({
    mutationFn: () => save({ data: { days, confirm: confirmed } }),
    onSuccess: (data) => {
      qc.setQueryData(["audit-retention"], data);
      setDraft(null);
      setConfirmed(false);
      toast.success("Política de retenção salva.");
    },
    onError: () => toast.error("Não foi possível salvar a política."),
  });
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <ClipboardList className="h-5 w-5" />
        <div>
          <h2 className="font-semibold">Auditoria</h2>
          <p className="text-sm text-muted-foreground">Retenção dos registros administrativos.</p>
        </div>
      </div>
      <Card className="shadow-sm">
        <CardContent className="space-y-4 p-4">
          {q.isError ? (
            <p className="text-sm text-destructive">Não foi possível consultar a política.</p>
          ) : q.isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando...</p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <p className="text-sm font-medium">Período de retenção</p>
                  <Select
                    value={String(days)}
                    onValueChange={(v) => {
                      setDraft(Number(v));
                      setConfirmed(false);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[0, 30, 60, 90, 180, 365].map((n) => (
                        <SelectItem key={n} value={String(n)}>
                          {n ? n + " dias" : "Ilimitada"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="text-sm text-muted-foreground">
                  <p>Ambiente: {q.data?.environment === "dev" ? "DEV" : "Produção"}</p>
                  <p>
                    Última limpeza:{" "}
                    {q.data?.lastRun
                      ? new Date(q.data.lastRun).toLocaleString("pt-BR")
                      : "Ainda não executada nesta sessão"}
                  </p>
                  <p>Registros removidos na última execução: {q.data?.lastDeleted ?? 0}</p>
                  {q.data?.lastError && (
                    <p className="text-destructive">Falha na última limpeza.</p>
                  )}
                </div>
              </div>
              {days > 0 && draft !== null && draft !== q.data?.days && (
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} />
                  <span>
                    Confirmo que os registros com mais de {days} dias serão excluídos
                    permanentemente pela rotina automática.
                  </span>
                </label>
              )}
              <p className="text-xs text-muted-foreground">
                A limpeza é executada a cada hora, em lotes limitados. Retenção ilimitada não exclui
                registros.
              </p>
              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={
                    mutation.isPending ||
                    draft === null ||
                    days === q.data?.days ||
                    (days > 0 && !confirmed)
                  }
                  onClick={() => mutation.mutate()}
                >
                  Salvar política
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
