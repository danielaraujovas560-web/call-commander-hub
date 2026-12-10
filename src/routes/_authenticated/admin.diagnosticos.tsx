import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Activity, RefreshCw } from "lucide-react";
import { AccessDeniedError, AccessDeniedBoundary } from "@/components/access-denied";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getDiagnostics } from "@/lib/diagnostics.functions";

export const Route = createFileRoute("/_authenticated/admin/diagnosticos")({
  head: () => ({ meta: [{ title: "Central de Diagnóstico — Painel PABX" }] }),
  beforeLoad: ({ context }) => {
    if (context.user?.role !== "admin") throw new AccessDeniedError();
  },
  errorComponent: AccessDeniedBoundary,
  component: DiagnosticsPage,
});

const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(1) + " GiB";
const duration = (seconds: number) => Math.floor(seconds / 86400) + "d " + Math.floor(seconds % 86400 / 3600) + "h " + Math.floor(seconds % 3600 / 60) + "min";

const ms = (v: number | null | undefined) => v == null ? "—" : v.toFixed(2) + " ms";
function DiagnosticsPage() {
  const fetch = useServerFn(getDiagnostics);
  const query = useQuery({ queryKey: ["admin-diagnostics"], queryFn: () => fetch(), refetchInterval: 15000, retry: false });
  const d = query.data;
  const stale = query.isError;
  const cards = d ? [
    { label: "CPU do host", value: d.system.cpuPercent == null ? "Indisponível" : d.system.cpuPercent + "%", detail: d.system.logicalCpus + " CPUs lógicas" },
    { label: "Memória do host", value: gib(d.system.memoryTotalBytes - d.system.memoryFreeBytes), detail: "Total: " + gib(d.system.memoryTotalBytes) + " · inclui cache do SO" },
    { label: "Disco /", value: d.system.disk ? gib(d.system.disk.availableBytes) : "Indisponível", detail: d.system.disk ? "Disponível de " + gib(d.system.disk.totalBytes) : "Sem leitura" },
    { label: "Latência AMI", value: ms(d.amiLatencyMs), detail: "Ping" },
    { label: "Latência ARI", value: ms(d.ari?.latencyMs), detail: "REST: canais e bridges em paralelo" },
    { label: "Canais ativos", value: d.ari?.channels ?? "Indisponível", detail: "ARI" },
    { label: "Bridges ativas", value: d.ari?.bridges ?? "Indisponível", detail: "ARI" },
    { label: "Chamadas ativas", value: d.asterisk.activeCalls ?? "Indisponível", detail: "AMI CoreStatus" },
  ] : [];
  return (
    <div className="space-y-4 p-2 md:p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="flex items-center gap-2 text-xl font-bold"><Activity className="h-5 w-5" /> Central de Diagnóstico</h1>
          <p className="text-sm text-muted-foreground">Monitoramento somente leitura · atualização a cada 15 segundos</p></div>
        <Button variant="outline" disabled={query.isFetching} onClick={() => query.refetch()}><RefreshCw className="mr-2 h-4 w-4" /> Atualizar</Button>
      </div>
      {query.isLoading && <p className="text-muted-foreground">Coletando métricas…</p>}
      {stale && <p role="alert" className="text-destructive">Falha ao atualizar. {d ? "Exibindo última amostra, não dados em tempo real." : "Diagnóstico indisponível."}</p>}
      {d && <>
        <p className="text-xs text-muted-foreground">Host do agente: {d.system.hostname} · Última coleta: {new Date(d.sampledAt).toLocaleString("pt-BR")}</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(c => <Card key={c.label}><CardHeader className="pb-2"><CardTitle className="text-sm font-medium">{c.label}</CardTitle></CardHeader><CardContent><p className="text-2xl font-bold">{c.value}</p><p className="text-xs text-muted-foreground">{c.detail}</p></CardContent></Card>)}
        </div>
        <Card><CardHeader><CardTitle className="text-base">Disponibilidade</CardTitle></CardHeader><CardContent className="space-y-3">
          {[{ name: "PABX Agent", status: d.agent.status, detail: duration(d.agent.uptimeSeconds) },
            { name: "Asterisk / AMI", status: d.asterisk.status, detail: [d.asterisk.startupDate, d.asterisk.startupTime].filter(Boolean).join(" ") },
            { name: "ARI REST", status: d.ari?.status ?? "unavailable", detail: ms(d.ari?.latencyMs) },
            { name: "ARI WebSocket", status: d.ari?.websocketStatus ?? "unknown", detail: "" },
            { name: "MariaDB", status: d.database.status, detail: d.database.latencyMs == null ? "" : d.database.latencyMs + " ms" }].map(s =>
            <div key={s.name} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2"><span>{s.name}</span><span className="text-xs text-muted-foreground">{s.detail}</span><Badge variant={s.status === "online" && !stale ? "secondary" : "outline"}>{stale ? "Desatualizado" : s.status === "online" ? "Online" : s.status === "unknown" ? "Não confirmado" : "Indisponível"}</Badge></div>)}
          <p className="text-xs text-muted-foreground">Uptime do host: {duration(d.system.uptimeSeconds)}</p>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Troncos SIP</CardTitle></CardHeader><CardContent className="space-y-3">
          {d.trunks?.status !== "online" ? <p className="text-muted-foreground">Coleta indisponível.</p> : d.trunks.rows.length === 0 ? <p>Nenhum tronco cadastrado.</p> : d.trunks.rows.map(t => <div key={t.endpoint} className="border-b pb-2"><p className="font-medium">{t.endpoint}</p>{t.contacts.length === 0 ? <p className="text-sm text-muted-foreground">Sem contato identificado</p> : t.contacts.map((c,i)=><div key={i} className="flex justify-between gap-2 text-sm"><span>{c.status === "Reachable" ? "Disponível" : c.status === "Unreachable" ? "Indisponível" : c.status === "NonQualified" ? "Sem Qualify" : c.status}</span><span>{ms(c.latencyMs)}</span></div>)}</div>)}
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Qualidade RTP / RTCP</CardTitle></CardHeader><CardContent className="space-y-3">
          {!d.rtp?.length ? <p className="text-muted-foreground">{d.asterisk.activeCalls === 0 ? "Sem chamadas ativas." : "Sem amostras RTCP recentes."}</p> : d.rtp.map(r => <div key={r.id} className="border-b pb-2"><p className="font-medium break-all">{r.channel}</p>{([["RX",r.rx],["TX",r.tx]] as const).map(([direction,s])=><div key={direction} className="text-sm"><p>{direction} · RTT: {ms(s?.rttMs)}</p>{s?.reports.map((report,i)=><p key={i} className="text-muted-foreground">SSRC {report.ssrc} · Perda bruta: {report.fractionLostRaw ?? "—"} · Perdidos acumulados: {report.cumulativeLost ?? "—"} · Jitter (ticks RTP): {report.jitterTimestampUnits ?? "—"}</p>)}</div>)}</div>)}
          <p className="text-xs text-muted-foreground">Amostras dos últimos 45 segundos. Jitter e fração de perda ainda em unidades brutas, até validar codec e formato do evento.</p>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Alertas da amostra</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
          {d.asterisk.status !== "online" && <p className="text-destructive">Sem resposta válida do AMI. Verifique conexão e permissões.</p>}
          {d.database.status !== "online" && <p className="text-destructive">Consulta de teste ao banco indisponível.</p>}
          {d.system.cpuPercent != null && d.system.cpuPercent >= 90 && <p>CPU acima de 90% nesta amostra.</p>}
          {d.system.disk && d.system.disk.totalBytes > 0 && d.system.disk.availableBytes / d.system.disk.totalBytes < 0.1 && <p>Menos de 10% de espaço disponível em /.</p>}
          <p className="text-xs text-muted-foreground">Alertas pontuais, sem histórico ou confirmação de causa.</p>
        </CardContent></Card>
      </>}
    </div>
  );
}
