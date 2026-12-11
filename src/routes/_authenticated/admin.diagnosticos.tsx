import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Activity, RefreshCw } from "lucide-react";
import { AccessDeniedError, AccessDeniedBoundary } from "@/components/access-denied";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getDiagnostics, type DiagnosticsSnapshot } from "@/lib/diagnostics.functions";

export const Route = createFileRoute("/_authenticated/admin/diagnosticos")({
  head: () => ({ meta: [{ title: "Central de Diagnóstico — Painel PABX" }] }),
  beforeLoad: ({ context }) => {
    if (context.user?.role !== "admin") throw new AccessDeniedError();
  },
  errorComponent: AccessDeniedBoundary,
  component: DiagnosticsPage,
});

const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(1) + " GiB";
const duration = (seconds: number) => [[Math.floor(seconds/86400),"d"],[Math.floor(seconds%86400/3600),"h"],[Math.floor(seconds%3600/60),"min"],[Math.floor(seconds%60),"s"]].filter(([n])=>Number(n)>0).map(([n,u])=>n+" "+u).join(" ")||"0 s";

const ms = (v: number | null | undefined) => v == null ? "—" : v.toFixed(2) + " ms";
function Meter({value}:{value:number|null}) {
  if(value==null || !Number.isFinite(value)) return null;
  const p=Math.max(0,Math.min(100,value));
  return <div className="mt-2"><div className="h-2 rounded-full bg-muted overflow-hidden" role="progressbar" aria-label="Utilização" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}><div className={`h-full rounded-full ${p>=90?"bg-red-500":p>=75?"bg-amber-500":"bg-blue-500"}`} style={{width:p+"%"}} /></div><p className="mt-1 text-xs text-muted-foreground">{p.toFixed(0)}% utilizado</p></div>;
}
function State({status}:{status:string}) {
  const good=status==="online"||status==="Reachable";
  const bad=status==="unavailable"||status==="Unreachable";
  return <Badge variant="outline" className={good?"text-green-600 border-green-500/40":bad?"text-red-500 border-red-500/40":"text-amber-600 border-amber-500/40"}>{good?"Disponível":bad?"Indisponível":status==="NonQualified"?"Sem Qualify":status==="stale"?"Desatualizado":"Não confirmado"}</Badge>;
}
function LatencyHistory({history}:{history:DiagnosticsSnapshot["history"]}) {
  const rows=history||[];
  const max=Math.max(10,...rows.flatMap(r=>[r.ami??0,r.ari??0,r.db??0]));
  const end=rows.at(-1)?.at??0;
  return <Card><CardHeader><CardTitle className="text-base">Latência · últimos 15 minutos</CardTitle></CardHeader><CardContent>
    {rows.length<2?<p className="text-sm text-muted-foreground">Aguardando novas amostras.</p>:<svg viewBox="0 0 600 160" className="w-full max-h-56" role="img" aria-label="Histórico de latência AMI, ARI e MariaDB">
      {[0,1,2,3,4].map(i=><g key={i}><line x1="48" x2="590" y1={10+i*32} y2={10+i*32} stroke="currentColor" opacity=".12"/><text x="0" y={14+i*32} fontSize="10" fill="currentColor">{(max*(1-i/4)).toFixed(0)} ms</text></g>)}
      {(["ami","ari","db"] as const).map((key,k)=>rows.map((r,i)=>{const prev=rows[i-1];const a=prev?.[key],b=r[key];if(!prev||a==null||b==null||r.at-prev.at>45000)return null;return <line key={key+i} x1={48+542*(prev.at-end+900000)/900000} x2={48+542*(r.at-end+900000)/900000} y1={138-128*a/max} y2={138-128*b/max} stroke={["#3b82f6","#a855f7","#14b8a6"][k]} strokeWidth="2"/>;}))}
      <text x="48" y="155" fontSize="10" fill="currentColor">-15 min</text><text x="560" y="155" fontSize="10" fill="currentColor">Agora</text>
    </svg>}
    <div className="flex gap-4 text-xs"><span className="text-blue-500">● AMI</span><span className="text-purple-500">● ARI</span><span className="text-teal-500">● MariaDB</span></div>
    <p className="mt-2 text-xs text-muted-foreground">Amostras sob demanda, em memória; lacunas indicam ausência de coleta.</p>
  </CardContent></Card>;
}
function MediaQuality({rows,activeCalls}:{rows:DiagnosticsSnapshot["rtp"];activeCalls:number|null}) {
  const groups=new Map<string,DiagnosticsSnapshot["rtp"]>();
  for(const r of rows||[]){const key=r.linkedid||r.id;groups.set(key,[...(groups.get(key)||[]),r]);}
  return <Card><CardHeader><CardTitle className="text-base">Qualidade de mídia · {groups.size} chamadas monitoradas</CardTitle></CardHeader><CardContent className="space-y-3">
    {!groups.size&&<p className="text-sm text-muted-foreground">{activeCalls===0?"Sem chamadas ativas.":"Aguardando relatórios RTCP."}</p>}
    {Array.from(groups,([id,channels])=><section key={id} className="rounded-lg border p-3 space-y-3"><p className="font-medium">Chamada · {channels.length} canais</p><div className="grid gap-3 md:grid-cols-2">{channels.map(r=><div key={r.id} className="rounded-md bg-muted/30 p-3"><p className="font-medium break-all">{r.channel.replace(/^PJSIP\\//,"").replace(/-[0-9a-f]{8}$/i,"")}</p><p className="text-xs text-muted-foreground">RTT da mídia</p><p className="text-xl font-semibold">{ms(r.tx?.rttMs)}</p><div className="grid grid-cols-2 gap-2 mt-2">{([["RX",r.rx],["TX",r.tx]] as const).map(([direction,s])=><div key={direction}><p className="text-xs text-muted-foreground">{direction} · perdas acumuladas</p><p className="font-medium">{s?.reports.length&&s.reports.every(x=>x.cumulativeLost!=null)?s.reports.reduce((a,x)=>a+(x.cumulativeLost??0),0):"—"}</p></div>)}</div><details className="mt-3 text-xs"><summary className="cursor-pointer text-muted-foreground">Detalhes técnicos</summary><p className="break-all">{r.channel}</p><p>Linkedid: {id}</p>{([["RX",r.rx],["TX",r.tx]] as const).map(([direction,s])=><div key={direction} className="mt-2"><p>{direction} · {s?new Date(s.at).toLocaleTimeString("pt-BR"):"Sem relatório"}</p>{s?.reports.map((x,i)=><p key={i} className="break-all">SSRC {x.ssrc} · Fração bruta {x.fractionLostRaw??"—"} · Jitter (ticks) {x.jitterTimestampUnits??"—"} · Perdidos {x.cumulativeLost??"—"}</p>)}</div>)}</details></div>)}</div></section>)}
    <p className="text-xs text-muted-foreground">Relatórios dos últimos 45 segundos. Perdas acumuladas por fluxo; jitter e fração bruta ainda sem conversão validada.</p>
  </CardContent></Card>;
}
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
          {cards.map(c => <Card key={c.label}><CardHeader className="pb-2"><CardTitle className="text-sm font-medium">{c.label}</CardTitle></CardHeader><CardContent><p className="text-2xl font-bold">{c.value}</p><p className="text-xs text-muted-foreground">{c.detail}</p><Meter value={c.label==="CPU do host"?d.system.cpuPercent:c.label==="Memória do host"&&d.system.memoryTotalBytes>0?100*(1-d.system.memoryFreeBytes/d.system.memoryTotalBytes):c.label==="Disco /"&&d.system.disk&&d.system.disk.totalBytes>0?100*(1-d.system.disk.availableBytes/d.system.disk.totalBytes):null}/></CardContent></Card>)}
        </div>
        <Card><CardHeader><CardTitle className="text-base">Disponibilidade</CardTitle></CardHeader><CardContent className="space-y-3">
          {[{ name: "PABX Agent", status: d.agent.status, detail: duration(d.agent.uptimeSeconds) },
            { name: "Asterisk / AMI", status: d.asterisk.status, detail: [d.asterisk.startupDate, d.asterisk.startupTime].filter(Boolean).join(" ") },
            { name: "ARI REST", status: d.ari?.status ?? "unavailable", detail: ms(d.ari?.latencyMs) },
            { name: "ARI WebSocket", status: d.ari?.websocketStatus ?? "unknown", detail: "" },
            { name: "MariaDB", status: d.database.status, detail: d.database.latencyMs == null ? "" : d.database.latencyMs + " ms" }].map(s =>
            <div key={s.name} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2"><span>{s.name}</span><span className="text-xs text-muted-foreground">{s.detail}</span><State status={stale?"stale":s.status}/></div>)}
          <p className="text-xs text-muted-foreground">Uptime do host: {duration(d.system.uptimeSeconds)}</p>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Troncos SIP</CardTitle></CardHeader><CardContent className="space-y-3">
          {d.trunks?.status !== "online" ? <p className="text-muted-foreground">Coleta indisponível.</p> : d.trunks.rows.length === 0 ? <p>Nenhum tronco cadastrado.</p> : d.trunks.rows.map(t => <div key={t.endpoint} className="border-b pb-2"><p className="font-medium">{t.endpoint}</p>{t.status === "unavailable" ? <p className="text-sm text-muted-foreground">Falha na consulta do endpoint.</p> : t.contacts.length === 0 ? <p className="text-sm text-muted-foreground">Sem contato identificado</p> : t.contacts.map((c,i)=><div key={i} className="flex justify-between gap-2 text-sm"><State status={stale?"stale":c.status}/><span>{ms(c.latencyMs)}</span></div>)}</div>)}
        </CardContent></Card>
        <LatencyHistory history={d.history}/>
        <MediaQuality rows={d.rtp} activeCalls={d.asterisk.activeCalls}/>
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
