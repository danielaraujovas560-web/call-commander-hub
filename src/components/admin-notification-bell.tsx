import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import {
  getDiagnosticInbox,
  markDiagnosticNotificationRead,
} from "@/lib/diagnostic-notifications.functions";
export function AdminNotificationBell() {
  const [open, setOpen] = useState(false),
    qc = useQueryClient(),
    load = useServerFn(getDiagnosticInbox),
    read = useServerFn(markDiagnosticNotificationRead);
  const query = useQuery({
    queryKey: ["admin-diagnostic-inbox"],
    queryFn: () => load(),
    refetchInterval: 15000,
    retry: false,
  });
  const date = (at: number) => new Date(at).toLocaleString("pt-BR");
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className="w-full justify-start"
          aria-label={`Notificações administrativas${query.data?.unread ? `, ${query.data.unread} não lidas` : ""}`}
        >
          <Bell className="mr-2 h-4 w-4" />
          Notificações{" "}
          {query.data && query.data.unread > 0 ? (
            <span className="ml-auto rounded-full bg-destructive px-2 text-xs text-destructive-foreground">
              {query.data.unread > 99 ? "99+" : query.data.unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="end"
        sideOffset={12}
        collisionPadding={12}
        className="max-h-[min(70vh,var(--radix-popover-content-available-height))] w-[min(92vw,26rem)] max-w-[var(--radix-popover-content-available-width)] overflow-auto p-3 shadow-lg"
      >
        <div className="flex items-center justify-between">
          <strong>Incidentes recentes</strong>
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Fechar
          </Button>
        </div>
        {query.isError && <p className="text-sm text-destructive">Notificações indisponíveis.</p>}
        {query.isLoading && (
          <p className="py-3 text-sm text-muted-foreground">Carregando notificações...</p>
        )}
        {!query.isLoading && !query.isError && !query.data?.items.length && (
          <p className="py-3 text-sm text-muted-foreground">Nenhuma notificação registrada.</p>
        )}
        {query.data?.items.map((item) => (
          <div className="space-y-1 border-b py-3 text-sm" key={item.id}>
            <div className="flex items-center gap-2">
              <strong>{item.incident.label}</strong>
              {!item.read && <span className="h-2 w-2 rounded-full bg-primary" />}
            </div>
            <p>
              {item.type === "opened"
                ? "Incidente aberto"
                : item.type === "severity"
                  ? "Gravidade alterada"
                  : "Incidente recuperado"}{" "}
              · {item.incident.severity === "critical" ? "Crítico" : "Atenção"}
            </p>
            <p className="text-xs text-muted-foreground">{date(item.createdAt)}</p>
            {!item.read && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await read({ data: { id: item.id } });
                    await qc.invalidateQueries({ queryKey: ["admin-diagnostic-inbox"] });
                  } catch {
                    // O item permanece não lido e a próxima atualização reconcilia o estado.
                  }
                }}
              >
                <CheckCheck className="mr-1 h-3 w-3" />
                Marcar como lida
              </Button>
            )}
          </div>
        ))}
        <a
          href="/admin/diagnosticos"
          className="block pt-2 text-sm underline"
          onClick={() => setOpen(false)}
        >
          Abrir Central de Diagnóstico
        </a>
      </PopoverContent>
    </Popover>
  );
}
