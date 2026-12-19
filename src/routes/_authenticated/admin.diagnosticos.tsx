import { DiagnosticMetricsExport } from "@/components/diagnostic-metrics-export";
import { DiagnosticAlertPolicy } from "@/components/diagnostic-alert-policy";
import { DiagnosticChart } from "@/components/diagnostic-chart";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  RefreshCw,
  BellRing,
  PhoneCall,
  Server,
  Database,
  FlaskConical,
  LayoutDashboard,
  Search,
  Cpu,
  MemoryStick,
  HardDrive,
  Radio,
} from "lucide-react";
import { AccessDeniedError, AccessDeniedBoundary } from "@/components/access-denied";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  getDiagnostics,
  getDiagnosticSimulation,
  acknowledgeDiagnosticAlert,
  simulateDiagnosticAlerts,
  type DiagnosticsSnapshot,
  type AlertsSnapshot,
} from "@/lib/diagnostics.functions";

export const Route = createFileRoute("/_authenticated/admin/diagnosticos")({
  head: () => ({ meta: [{ title: "Central de Diagnóstico — Painel PABX" }] }),
  beforeLoad: ({ context }) => {
    if (context.user?.role !== "admin") throw new AccessDeniedError();
  },
  errorComponent: AccessDeniedBoundary,
  component: DiagnosticsPage,
});

function DiagnosticSelect({
  value,
  onChange,
  options,
  label,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  options: readonly (readonly [string, string])[];
  label: string;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={!options.length}>
      <SelectTrigger aria-label={label} className={"h-9 bg-background " + className}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
function FilterSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative min-w-0 flex-1">
      <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
      <Input
        className="pl-9 bg-background"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(1) + " GiB";
const duration = (seconds: number) =>
  [
    [Math.floor(seconds / 86400), "d"],
    [Math.floor((seconds % 86400) / 3600), "h"],
    [Math.floor((seconds % 3600) / 60), "min"],
    [Math.floor(seconds % 60), "s"],
  ]
    .filter(([n]) => Number(n) > 0)
    .map(([n, u]) => n + " " + u)
    .join(" ") || "0 s";

const ms = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2) + " ms");
function Meter({ value }: { value: number | null }) {
  if (value == null || !Number.isFinite(value)) return null;
  const p = Math.max(0, Math.min(100, value));
  return (
    <div className="mt-2">
      <div
        className="h-2 rounded-full bg-muted overflow-hidden"
        role="progressbar"
        aria-label="Utilização"
        aria-valuenow={Math.round(p)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full ${p >= 90 ? "bg-red-500" : p >= 75 ? "bg-amber-500" : "bg-blue-500"}`}
          style={{ width: p + "%" }}
        />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{p.toFixed(0)}% utilizado</p>
    </div>
  );
}
function State({ status }: { status: string }) {
  const good = status === "online" || status === "Reachable";
  const bad = status === "unavailable" || status === "Unreachable";
  return (
    <Badge
      variant="outline"
      className={
        good
          ? "text-green-600 border-green-500/40"
          : bad
            ? "text-red-500 border-red-500/40"
            : "text-amber-600 border-amber-500/40"
      }
    >
      {good
        ? "Disponível"
        : bad
          ? "Indisponível"
          : status === "NonQualified"
            ? "Sem Qualify"
            : status === "stale"
              ? "Desatualizado"
              : "Não confirmado"}
    </Badge>
  );
}
function LatencyHistory({ history }: { history: DiagnosticsSnapshot["history"] }) {
  const [period, setPeriod] = useState(15);
  const [visible, setVisible] = useState<string[]>(["ami", "ari", "db"]);
  const [separate, setSeparate] = useState(false);
  const end = history?.at(-1)?.at ?? 0;
  const rows = (history || []).filter((r) => r.at >= end - period * 60000);
  const data: DiagnosticsSnapshot["history"] = [];
  for (const r of rows) {
    const prev = data.at(-1);
    if (prev && r.at - prev.at > 45000)
      data.push({ at: prev.at + 15000, ami: null, ari: null, db: null });
    data.push(r);
  }
  const series = [
    { key: "ami", name: "AMI", color: "#3b82f6" },
    { key: "ari", name: "ARI", color: "#a855f7" },
    { key: "db", name: "MariaDB", color: "#14b8a6" },
  ] as const;
  const chart = (keys: string[]) => (
    <DiagnosticChart
      rows={data}
      series={series.filter((s) => keys.includes(s.key))}
      unit="ms"
      height={208}
      showLegend={false}
    />
  );
  return (
    <Card className="min-w-0 shadow-sm">
      <CardHeader className="p-4">
        <CardTitle className="text-base">Histórico de latência</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0">
        <div className="flex flex-wrap gap-2">
          {[1, 5, 15].map((p) => (
            <Button
              key={p}
              size="sm"
              variant={period === p ? "default" : "outline"}
              onClick={() => setPeriod(p)}
            >
              {p} min
            </Button>
          ))}
          <Button
            size="sm"
            variant={separate ? "default" : "outline"}
            onClick={() => setSeparate(!separate)}
          >
            Escalas independentes
          </Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {series.map((s) => {
            const values = rows.map((r) => r[s.key]).filter((v): v is number => v != null);
            return (
              <button
                key={s.key}
                aria-pressed={visible.includes(s.key)}
                className={
                  "text-left rounded border p-3 " + (visible.includes(s.key) ? "" : "opacity-50")
                }
                onClick={() =>
                  setVisible((v) =>
                    v.includes(s.key) ? v.filter((k) => k !== s.key) : [...v, s.key],
                  )
                }
              >
                <span style={{ color: s.color }}>{s.name}</span>
                <p className="text-xl font-semibold">{ms(rows.at(-1)?.[s.key])}</p>
                <p className="text-xs">
                  Mín {ms(values.length ? Math.min(...values) : null)} · Méd{" "}
                  {ms(values.length ? values.reduce((a, b) => a + b, 0) / values.length : null)} ·
                  Máx {ms(values.length ? Math.max(...values) : null)}
                </p>
              </button>
            );
          })}
        </div>
        {rows.length < 2 ? (
          <p>Aguardando novas amostras.</p>
        ) : visible.length === 0 ? (
          <p>Selecione uma série.</p>
        ) : separate ? (
          <div className="grid gap-3 xl:grid-cols-3">
            {series
              .filter((s) => visible.includes(s.key))
              .map((s) => (
                <div key={s.key} className="min-w-0 rounded-lg border p-3">
                  <p className="mb-2 text-sm font-medium">{s.name} (ms)</p>
                  {chart([s.key])}
                </div>
              ))}
          </div>
        ) : (
          chart(visible)
        )}
        <p className="text-xs text-muted-foreground">
          Janela de até {period} min, ajustada às amostras disponíveis. Lacunas indicam ausência de
          coleta.
        </p>
      </CardContent>
    </Card>
  );
}
const qualityColors = {
  unknown: "text-muted-foreground border-muted-foreground/30",
  excellent: "text-green-600 border-green-500/40",
  good: "text-emerald-600 border-emerald-500/40",
  warning: "text-amber-600 border-amber-500/40",
  poor: "text-orange-600 border-orange-500/40",
  critical: "text-red-600 border-red-500/40",
};
const qualityNames = {
  unknown: "Sem dados",
  excellent: "Excelente",
  good: "Boa",
  warning: "Atenção",
  poor: "Ruim",
  critical: "Crítica",
};
function MediaQuality({
  media,
  page,
  setPage,
  search,
  setSearch,
  type,
  setType,
  quality,
  setQuality,
}: {
  media: DiagnosticsSnapshot["media"];
  page: number;
  setPage: (v: number) => void;
  search: string;
  setSearch: (v: string) => void;
  type: string;
  setType: (v: string) => void;
  quality: string;
  setQuality: (v: string) => void;
}) {
  const [expanded, setExpanded] = useState("");
  if (!media) return null;
  const s = media.summary;
  return (
    <Card className="min-w-0 shadow-sm">
      <CardHeader className="p-4">
        <CardTitle className="text-base">Qualidade de mídia</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-0">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {[
            ["Canais PJSIP", s.channels],
            ["Sessões", s.sessions],
            ["Conferências identificadas", s.conferences],
            ["RTT médio", ms(s.averageRtt)],
          ].map(([label, value]) => (
            <div key={label} className="border rounded-lg p-3">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p
                className={
                  "text-xl font-semibold " +
                  (String(label).startsWith("Críticos")
                    ? "text-red-600"
                    : String(label).startsWith("Atenção")
                      ? "text-amber-600"
                      : label === "Resolvidos"
                        ? "text-emerald-600"
                        : "")
                }
              >
                {value}
              </p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {Object.entries(s.counts).map(([q, n]) => (
            <button
              key={q}
              aria-pressed={quality === q}
              onClick={() => {
                setQuality(quality === q ? "all" : q);
                setPage(1);
              }}
              className={
                "rounded-full border px-2 py-1 text-xs " +
                qualityColors[q as keyof typeof qualityColors] +
                (quality === q ? " ring-2 ring-current" : "")
              }
            >
              {qualityNames[q as keyof typeof qualityNames]}: {n}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Classificação pela pior métrica disponível (RTT, perda ou jitter). {s.partial} canais sem
          métricas completas.{" "}
          {!s.topologyAvailable && "Topologia ARI indisponível; agrupamento parcial."}
        </p>
        <div className="grid gap-2 rounded-lg bg-muted/30 p-3 sm:grid-cols-[minmax(0,1fr)_160px_180px]">
          <FilterSearch
            placeholder="Buscar ramal, tronco ou sala"
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
          />
          <DiagnosticSelect
            label="Tipo de sessão"
            value={type}
            onChange={(v) => {
              setType(v);
              setPage(1);
            }}
            options={[
              ["all", "Todos os tipos"],
              ["call", "Linkedid"],
              ["bridge", "Bridge"],
              ["conference", "Conferência"],
              ["trunk", "Tronco"],
              ["extension", "Ramal"],
            ]}
          />
          <DiagnosticSelect
            label="Qualidade"
            value={quality}
            onChange={(v) => {
              setQuality(v);
              setPage(1);
            }}
            options={[["all", "Todas as qualidades"], ...Object.entries(qualityNames)]}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground border-b">
                <th className="p-2">Sessão</th>
                <th>Canais</th>
                <th>RTT máximo</th>
                <th>Jitter máximo</th>
                <th>Perda máxima</th>
                <th>Qualidade</th>
              </tr>
            </thead>
            <tbody>
              {media.sessions.map((g) => (
                <SessionRows
                  key={g.id}
                  g={g}
                  open={expanded === g.id}
                  toggle={() => setExpanded(expanded === g.id ? "" : g.id)}
                />
              ))}
            </tbody>
          </table>
        </div>
        {!media.total && (
          <p className="text-sm text-muted-foreground">Nenhuma sessão encontrada.</p>
        )}
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            disabled={media.page <= 1}
            onClick={() => setPage(media.page - 1)}
          >
            Anterior
          </Button>
          <span className="text-xs">
            Página {media.page} de {Math.max(1, Math.ceil(media.total / media.pageSize))} ·{" "}
            {media.total} sessões
          </span>
          <Button
            variant="outline"
            disabled={media.page * media.pageSize >= media.total}
            onClick={() => setPage(media.page + 1)}
          >
            Próxima
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
const percent = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2) + "%");
const countText = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("pt-BR"));
const yesNo = (v: boolean | null | undefined) => (v == null ? "Não confirmado" : v ? "Sim" : "Não");
function SessionRows({
  g,
  open,
  toggle,
}: {
  g: DiagnosticsSnapshot["media"]["sessions"][number];
  open: boolean;
  toggle: () => void;
}) {
  return (
    <>
      <tr className="border-b">
        <td className="p-2">
          <button className="text-left font-medium" onClick={toggle} aria-expanded={open}>
            {open ? "▾" : "▸"} {g.name}
          </button>
          <p className="text-xs text-muted-foreground">
            {g.type === "conference" ? "Conferência" : g.type === "bridge" ? "Bridge" : "Linkedid"}
          </p>
        </td>
        <td>{g.channelCount}</td>
        <td>{ms(g.rttMs)}</td>
        <td>{ms(g.jitterMs)}</td>
        <td>{percent(g.lossPercent)}</td>
        <td>
          <Badge variant="outline" className={qualityColors[g.quality]}>
            {qualityNames[g.quality]}
          </Badge>
          {!!g.partial && (
            <p className="text-xs text-muted-foreground">
              {g.partial} canais com dados incompletos
            </p>
          )}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6} className="p-3 bg-muted/30">
            <div className="grid gap-3 xl:grid-cols-2">
              {g.channels.map((c) => {
                const m = c.metrics,
                  partial = c.rttMs == null || c.jitterMs == null || c.lossPercent == null;
                return (
                  <details key={c.id} className="rounded-lg border bg-background p-4">
                    <summary className="cursor-pointer font-medium">
                      {c.endpoint} · {ms(c.rttMs)} ·{" "}
                      <span className={qualityColors[c.quality]}>{qualityNames[c.quality]}</span>
                      {partial && <span className="text-xs text-muted-foreground"> (parcial)</span>}
                    </summary>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {c.kind === "trunk" ? "Tronco SIP" : "Ramal"} ·{" "}
                      {c.codec ?? "Codec não confirmado"} ·{" "}
                      {c.clockHz == null ? "Clock desconhecido" : countText(c.clockHz) + " Hz"}
                    </p>
                    <div className="my-3 grid grid-cols-2 gap-2">
                      {[
                        ["RTT", ms(c.rttMs)],
                        ["Jitter máximo", ms(c.jitterMs)],
                        ["Perda no intervalo", percent(c.lossPercent)],
                        ["Codec", c.codec ?? "—"],
                      ].map(([label, value]) => (
                        <div key={label} className="rounded-lg bg-muted/40 p-3">
                          <p className="text-xs text-muted-foreground">{label}</p>
                          <p className="text-lg font-semibold">{value}</p>
                        </div>
                      ))}
                    </div>
                    {partial && (
                      <p className="text-xs text-amber-600">
                        Qualidade parcial: uma ou mais métricas indisponíveis.
                      </p>
                    )}
                    {m && (
                      <>
                        <div className="grid grid-cols-2 gap-2 mt-3">
                          {(["rx", "tx"] as const).map((dir) => (
                            <div key={dir} className="rounded border p-3 space-y-1 text-sm">
                              <p className="font-semibold">
                                {dir === "rx" ? "RX · Recepção" : "TX · Transmissão"}
                              </p>
                              <p>Jitter: {ms(dir === "rx" ? m.rxJitterMs : m.txJitterMs)}</p>
                              <p>
                                Perda estimada:{" "}
                                {percent(dir === "rx" ? m.rxLossPercent : m.txLossPercent)}
                              </p>
                              <p>Pacotes: {countText(dir === "rx" ? m.rxPackets : m.txPackets)}</p>
                              <p>
                                Perdas acumuladas: {countText(dir === "rx" ? m.rxLost : m.txLost)}
                              </p>
                              <p>
                                Pacotes no intervalo:{" "}
                                {countText(dir === "rx" ? m.rxDelta : m.txDelta)}
                              </p>
                            </div>
                          ))}
                        </div>
                        <p className="mt-3 text-sm">
                          Hold: {yesNo(m.hold)} · Direct media: {yesNo(m.directMedia)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          MES nativo (não MOS): rxmes {m.rxmes?.toFixed(2) ?? "—"} · txmes{" "}
                          {m.txmes?.toFixed(2) ?? "—"}
                        </p>
                        {m.mediaWarning && (
                          <p role="alert" className="mt-2 text-amber-600 text-sm">
                            Possível interrupção RTP ({m.mediaWarning.toUpperCase()}); confirme o
                            áudio. Silêncio ou DTX podem afetar os contadores.
                          </p>
                        )}
                      </>
                    )}
                    <details className="mt-3 border-t pt-2">
                      <summary className="cursor-pointer text-sm">Dados técnicos RTCP</summary>
                      <p className="text-xs break-all">
                        {c.channel} · Linkedid {c.linkedid}
                      </p>
                      {(
                        [
                          ["RX", c.rx],
                          ["TX", c.tx],
                        ] as const
                      ).map(([direction, s]) => (
                        <div key={direction} className="text-xs mt-2">
                          {direction} ·{" "}
                          {s ? new Date(s.at).toLocaleTimeString("pt-BR") : "Sem relatório"}
                          {s?.reports.map((r, i) => (
                            <p key={i}>
                              SSRC {r.ssrc} · Fração bruta {r.fractionLostRaw ?? "—"} · Jitter ticks{" "}
                              {r.jitterTimestampUnits ?? "—"} · Perda acumulada{" "}
                              {r.cumulativeLost ?? "—"}
                            </p>
                          ))}
                        </div>
                      ))}
                    </details>
                  </details>
                );
              })}
            </div>
            {g.channelCount > g.channels.length && (
              <p>Exibindo os primeiros {g.channels.length} participantes.</p>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
function SimulationPanel() {
  const [count, setCount] = useState(300),
    [conferences, setConferences] = useState(true),
    [problems, setProblems] = useState(true);
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [type, setType] = useState("all"),
    [quality, setQuality] = useState("all");
  const fetch = useServerFn(getDiagnosticSimulation);
  const query = useQuery({
    queryKey: ["diagnostics-simulation", count, conferences, problems, page, search, type, quality],
    queryFn: () => fetch({ data: { count, conferences, problems, page, search, type, quality } }),
    retry: false,
  });
  return (
    <div className="space-y-3 border-2 border-amber-500 rounded-lg p-3">
      <p className="font-bold text-amber-600">
        SIMULAÇÃO DEV — dados fictícios, não são chamadas reais
      </p>
      <div className="flex flex-wrap gap-4 items-center">
        <DiagnosticSelect
          className="w-36"
          label="Quantidade de canais"
          value={String(count)}
          onChange={(v) => {
            setCount(Number(v));
            setPage(1);
          }}
          options={[50, 300, 500, 1000, 2000].map((n) => [String(n), n + " canais"])}
        />
        <div className="flex items-center gap-2">
          <Checkbox
            id="sim-conferences"
            checked={conferences}
            onCheckedChange={(v) => {
              setConferences(v === true);
              setPage(1);
            }}
          />
          <label htmlFor="sim-conferences" className="text-sm">
            Conferências
          </label>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id="sim-problems"
            checked={problems}
            onCheckedChange={(v) => {
              setProblems(v === true);
              setPage(1);
            }}
          />
          <label htmlFor="sim-problems" className="text-sm">
            Problemas de qualidade
          </label>
        </div>
      </div>
      {query.isError && <p role="alert">Simulação indisponível.</p>}
      {query.isFetching && <p>Gerando cenário…</p>}
      {query.data && (
        <>
          <LatencyHistory history={query.data.history} />
          <MediaQuality
            media={query.data.media}
            {...{ page, setPage, search, setSearch, type, setType, quality, setQuality }}
          />
        </>
      )}
    </div>
  );
}
function TrunkMonitorPanel({
  trunks,
  stale,
}: {
  trunks: DiagnosticsSnapshot["trunks"];
  stale: boolean;
}) {
  const [selected, setSelected] = useState("");
  return (
    <Card className="min-w-0 shadow-sm">
      <CardHeader className="p-4">
        <CardTitle className="text-base">Monitoramento dos troncos SIP</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0">
        {trunks.registration?.status === "online" &&
          trunks.registration.rows.some(
            (r) => !trunks.rows.some((t) => t.endpoint === r.endpoint),
          ) && (
            <div className="text-xs text-muted-foreground">
              Registros sem associação confirmada:{" "}
              {trunks.registration.rows
                .filter((r) => !trunks.rows.some((t) => t.endpoint === r.endpoint))
                .map((r) => r.name + ": " + r.status)
                .join(" · ")}
            </div>
          )}
        <p className="text-xs text-muted-foreground">
          Histórico em memória de até 1 hora, sob demanda. Disponibilidade por amostras conhecidas,
          não SLA contínuo. Qualify a cada 60 s.
        </p>
        {trunks.status !== "online" ? (
          <p>Coleta indisponível.</p>
        ) : trunks.rows.length === 0 ? (
          <p>Nenhum tronco cadastrado.</p>
        ) : (
          trunks.rows.map((t) => {
            const m = t.monitor;
            return (
              <div key={t.endpoint} className="rounded-lg border p-3 space-y-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <button
                    className="font-medium text-left"
                    aria-expanded={selected === t.endpoint}
                    onClick={() => setSelected(selected === t.endpoint ? "" : t.endpoint)}
                  >
                    {selected === t.endpoint ? "▾" : "▸"} {t.endpoint}
                  </button>
                  <State
                    status={
                      stale
                        ? "stale"
                        : m?.state === "up"
                          ? "online"
                          : m?.state === "down"
                            ? "unavailable"
                            : "unknown"
                    }
                  />
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                  {[
                    ["Disponibilidade amostral", percent(m?.availability)],
                    ["Canais ativos", countText(m?.activeChannels)],
                    ["Pico observado", countText(m?.peakChannels)],
                    ["Latência média", ms(m?.average)],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-md bg-muted/40 p-2">
                      <p className="text-xs text-muted-foreground">{label}</p>
                      <p className="font-semibold">{value}</p>
                    </div>
                  ))}
                </div>
                {m?.flapping && (
                  <p className="text-amber-600 text-sm">
                    Oscilação: pelo menos 3 mudanças confirmadas em 10 minutos.
                  </p>
                )}
                {selected === t.endpoint && (
                  <div className="space-y-3">
                    <p className="text-sm">
                      Mín {ms(m?.min)} · Máx {ms(m?.max)} · {m?.knownSamples ?? 0} amostras
                      conhecidas · {m?.unknownSamples ?? 0} desconhecidas
                    </p>
                    {m ? (
                      <DiagnosticChart
                        rows={m.history.flatMap((s, i) =>
                          i > 0 && s.at - m.history[i - 1].at > 90000
                            ? [{ at: m.history[i - 1].at + 60000, latencyMs: null }, s]
                            : [s],
                        )}
                        series={[{ key: "latencyMs", name: "Qualify" }]}
                        unit="ms"
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Aguardando novas amostras de latência.
                      </p>
                    )}
                    <div className="space-y-1 text-sm">
                      {t.contacts.map((c, i) => (
                        <div key={i} className="flex justify-between">
                          <State status={stale ? "stale" : c.status} />
                          <span>{ms(c.latencyMs)}</span>
                        </div>
                      ))}
                    </div>
                    <p className="font-medium text-sm">Mudanças observadas</p>
                    {m?.transitions.length ? (
                      m.transitions
                        .slice(-10)
                        .reverse()
                        .map((t) => (
                          <p key={t.at} className="text-xs">
                            {new Date(t.at).toLocaleTimeString("pt-BR")} ·{" "}
                            {t.state === "up" ? "Disponível" : "Indisponível"}
                          </p>
                        ))
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Nenhuma mudança confirmada na janela.
                      </p>
                    )}
                    <p className="text-sm">
                      Chamadas (Linkedid): {countText(m?.activeCalls)} · Pico observado:{" "}
                      {countText(m?.peakCalls)}
                    </p>
                    <div className="text-xs text-muted-foreground">
                      Registro SIP de saída:{" "}
                      {!trunks.registration || trunks.registration.status !== "online"
                        ? "Consulta indisponível"
                        : trunks.registration.rows.length === 0
                          ? "Não aplicável (nenhum registro configurado)"
                          : trunks.registration.rows.filter((r) => r.endpoint === t.endpoint).length
                            ? trunks.registration.rows
                                .filter((r) => r.endpoint === t.endpoint)
                                .map((r) => r.name + ": " + r.status)
                                .join(" · ")
                            : "Nenhum registro explicitamente associado"}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
function DatabasePanel({ data }: { data: NonNullable<DiagnosticsSnapshot["databaseDetails"]> }) {
  const n = (v: number | null | undefined) =>
    v == null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const s = data.status;
  const metrics: [string, string][] = [
    ["Conexões abertas", n(s?.Threads_connected) + " / " + n(data.limit)],
    ["Threads executando", n(s?.Threads_running)],
    ["Pico de conexões", n(s?.Max_used_connections)],
    [
      "Consultas/s",
      data.qps == null && s?.Questions != null && data.history.length === 1
        ? "Aguardando segunda coleta"
        : n(data.qps),
    ],
    ["Consultas lentas (acumulado)", n(s?.Slow_queries)],
    ["Tentativas abortadas (acumulado)", n(s?.Aborted_connects)],
    ["Consultas lentas/min", n(data.slowPerMinute)],
    ["Tentativas abortadas/min", n(data.abortedPerMinute)],
    ["Uptime", s?.Uptime == null ? "—" : duration(s.Uptime)],
    [
      "Tamanho estimado do schema",
      data.sizeBytes == null ? "—" : n(data.sizeBytes / 1048576) + " MiB",
    ],
  ];
  const chart = (keys: string[]) => (
    <DiagnosticChart
      rows={data.history}
      series={keys.map((key) => ({
        key,
        name: (
          {
            qps: "Consultas/s",
            connected: "Abertas",
            running: "Executando",
            slowPerMinute: "Lentas/min",
            abortedPerMinute: "Abortadas/min",
          } as Record<string, string>
        )[key],
      }))}
      unit={
        keys.includes("qps")
          ? "consultas/s"
          : keys.includes("connected")
            ? "conexões / threads"
            : "eventos/min"
      }
    />
  );
  return (
    <Card className="min-w-0 shadow-sm">
      <CardHeader className="p-4">
        <CardTitle className="text-base">MariaDB e ODBC</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-0">
        <p className="text-xs text-muted-foreground">
          Métricas globais do servidor · coleta{" "}
          {new Date(data.sampledAt).toLocaleTimeString("pt-BR")} · tamanho estimado do schema
          visível ao usuário
        </p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {metrics.map(([label, value]) => (
            <div key={label} className="rounded-lg bg-muted/40 p-3">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="font-semibold">{value}</p>
            </div>
          ))}
        </div>
        <Meter
          value={
            s?.Threads_connected != null && data.limit != null && data.limit > 0
              ? (100 * s.Threads_connected) / data.limit
              : null
          }
        />
        <p className="text-xs text-muted-foreground">
          Limite global de conexões · tamanho do schema coletado às{" "}
          {new Date(data.sizeSampledAt).toLocaleTimeString("pt-BR")}
        </p>
        <h3 className="font-medium">Pool do agente (estimativa mysql2)</h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {(
            [
              ["Limite", data.pool?.limit],
              ["Abertas", data.pool?.total],
              ["Livres", data.pool?.free],
              ["Ocupadas", data.pool?.busy],
              ["Fila", data.pool?.waiting],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="rounded-lg bg-muted/40 p-3">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p>{n(value)}</p>
            </div>
          ))}
        </div>
        <div className="grid gap-3 xl:grid-cols-3">
          {[
            { title: "Consultas por segundo", keys: ["qps"] },
            { title: "Conexões e threads", keys: ["connected", "running"] },
            {
              title: "Consultas lentas e abortadas/min",
              keys: ["slowPerMinute", "abortedPerMinute"],
            },
          ].map((c) => (
            <div key={c.title} className="min-w-0 rounded-lg border p-3">
              <h3 className="mb-3 text-sm font-medium">{c.title}</h3>
              {chart(c.keys)}
            </div>
          ))}
        </div>
        <h3 className="font-medium">ODBC do Asterisk</h3>
        <p className="text-xs text-muted-foreground">
          Conexões abertas no limite não indicam saturação. Cache indica disponibilidade para
          reutilização, não comprova conectividade.
        </p>
        {data.odbc === null ? (
          <p>Coleta ODBC indisponível.</p>
        ) : data.odbc.length === 0 ? (
          <p>Nenhum DSN identificado.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  {[
                    "Nome",
                    "DSN",
                    "Abertas / limite",
                    "Em cache",
                    "Fora do cache (estimativa)",
                    "Cache",
                    "Logging",
                    "Conectado",
                  ].map((k) => (
                    <th key={k} className="text-left p-2">
                      {k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.odbc.map((r, i) => (
                  <tr key={i} className="border-t">
                    <td className="p-2">{r.name}</td>
                    <td>{r.dsn ?? "—"}</td>
                    <td>
                      {n(r.active)} / {n(r.limit)}
                    </td>
                    <td>
                      {n(r.cached)} / {n(r.cacheTotal)}
                    </td>
                    <td>
                      {n(
                        r.active != null && r.cached != null && r.active >= r.cached
                          ? r.active - r.cached
                          : null,
                      )}
                    </td>
                    <td>{r.cacheType ?? "—"}</td>
                    <td>{r.logging == null ? "—" : r.logging ? "Ativo" : "Desativado"}</td>
                    <td>{r.connected === null ? "Não informado" : r.connected ? "Sim" : "Não"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
function InfrastructurePanel({
  data,
  total,
}: {
  data: NonNullable<DiagnosticsSnapshot["infrastructure"]>;
  total: number;
}) {
  const [service, setService] = useState("asterisk"),
    [iface, setIface] = useState(""),
    [metric, setMetric] = useState("cpu");
  const [taskSearch, setTaskSearch] = useState(""),
    [taskPage, setTaskPage] = useState(1);
  const filtered = (data.taskprocessors?.rows ?? []).filter((r) =>
    r.name.toLowerCase().includes(taskSearch.toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 20)),
    currentPage = Math.min(taskPage, pages);
  const n = (v: number | null | undefined) =>
    v == null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const mb = (v: number | null | undefined) => (v == null ? "—" : n(v / 1048576) + " MiB");
  const selected =
    iface || data.network.find((r) => r.name !== "lo")?.name || data.network[0]?.name || "";
  const rawPoints = data.history.map((h) => ({
    at: h.at,
    cpu: h.processes.find((p) => p.service === service)?.cpu ?? null,
    rss:
      h.processes.find((p) => p.service === service)?.rss == null
        ? null
        : h.processes.find((p) => p.service === service)!.rss! / 1048576,
    rx: h.network.find((p) => p.name === selected)?.rxMbps ?? null,
    tx: h.network.find((p) => p.name === selected)?.txMbps ?? null,
  }));
  const points = rawPoints.flatMap((r, i) =>
    i > 0 && r.at - rawPoints[i - 1].at > 45000
      ? [{ at: rawPoints[i - 1].at + 15000, cpu: null, rss: null, rx: null, tx: null }, r]
      : [r],
  );
  const taskPoints = data.history
    .filter(
      (h, i, a) =>
        i === 0 || h.taskSampleAt !== a[i - 1].taskSampleAt || h.queued !== a[i - 1].queued,
    )
    .map((h) => ({ at: h.taskSampleAt ?? h.at, queued: h.queued ?? null }));
  const taskHistory = taskPoints.flatMap((r, i) =>
    i > 0 && r.at - taskPoints[i - 1].at > 90000
      ? [{ at: taskPoints[i - 1].at + 30000, queued: null }, r]
      : [r],
  );
  const chart = (keys: string[], rows: object[] = points) => (
    <DiagnosticChart
      rows={rows}
      series={keys.map((key) => ({
        key,
        name: (
          { cpu: "CPU", rss: "RAM", rx: "RX", tx: "TX", queued: "Pendentes" } as Record<
            string,
            string
          >
        )[key],
      }))}
      unit={
        keys.includes("cpu")
          ? "%"
          : keys.includes("rss")
            ? "MiB"
            : keys.includes("rx")
              ? "Mbps"
              : "tarefas"
      }
    />
  );
  return (
    <Card className="min-w-0 shadow-sm">
      <CardHeader className="p-4">
        <CardTitle className="text-base">Infraestrutura do PABX</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-0">
        <p className="text-xs text-muted-foreground">
          Processos locais do host do agente; taskprocessors do Asterisk conectado via AMI.{" "}
          {data.localAmi ? "AMI local configurado." : "AMI remoto ou localização não confirmada."}{" "}
          Histórico sob demanda, até 15 minutos.
        </p>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
          {[
            ["RAM disponível", mb(data.memory.available) + " / " + mb(total)],
            [
              "Swap",
              data.memory.swapTotal === 0
                ? "Não configurada"
                : data.memory.swapTotal == null || data.memory.swapFree == null
                  ? "—"
                  : mb(data.memory.swapTotal - data.memory.swapFree) +
                    " / " +
                    mb(data.memory.swapTotal),
            ],
            ["Load 1 / 5 / 15 min", data.load.map(n).join(" / ")],
          ].map(([l, v]) => (
            <div key={l} className="rounded-lg bg-muted/40 p-3">
              <p className="text-xs text-muted-foreground">{l}</p>
              <p className="font-semibold">{v}</p>
            </div>
          ))}
        </div>
        <h3 className="font-medium">Processos principais</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr>
                {["Serviço", "PID", "CPU do host", "RSS", "Threads", "Uptime", "FDs / limite"].map(
                  (l) => (
                    <th key={l} className="p-2">
                      {l}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {data.processes.map((p) => (
                <tr key={p.service} className="border-t">
                  <td className="p-2">{p.service}</td>
                  <td>{p.pid ?? "—"}</td>
                  <td>{p.cpu == null ? "—" : n(p.cpu) + "%"}</td>
                  <td>{mb(p.rss)}</td>
                  <td>{n(p.threads)}</td>
                  <td>{p.uptimeSeconds == null ? "—" : duration(p.uptimeSeconds)}</td>
                  <td>
                    {n(p.fds)} / {n(p.fdLimit)}
                    {p.fds != null && p.fdLimit != null && p.fdLimit > 0 && (
                      <Meter value={(100 * p.fds) / p.fdLimit} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          —: indisponível, sem permissão ou aguardando segunda amostra. RSS e CPU do PID principal,
          não soma dos workers.
        </p>
        <div className="rounded-lg border p-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-sm font-medium">Histórico do processo</h3>
            <DiagnosticSelect
              label="Serviço"
              className="w-44"
              value={service}
              onChange={setService}
              options={data.processes.map((p) => [p.service, p.service])}
            />
            <DiagnosticSelect
              label="Métrica"
              className="w-36"
              value={metric}
              onChange={setMetric}
              options={[
                ["cpu", "CPU (%)"],
                ["rss", "RAM (MiB)"],
              ]}
            />
          </div>
          {chart([metric])}
        </div>
        <h3 className="font-medium">Interfaces de rede</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr>
                {["Interface", "RX Mbps", "TX Mbps", "Erros RX/TX", "Descartes RX/TX"].map((l) => (
                  <th key={l} className="p-2">
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.network.map((r) => (
                <tr key={r.name} className="border-t">
                  <td className="p-2">{r.name}</td>
                  <td>{n(r.rxMbps)}</td>
                  <td>{n(r.txMbps)}</td>
                  <td>
                    {r.rxErrors} / {r.txErrors}
                  </td>
                  <td>
                    {r.rxDrops} / {r.txDrops}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="rounded-lg border p-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-sm font-medium">Tráfego de rede</h3>
            <DiagnosticSelect
              className="w-36"
              label="Interface"
              value={selected}
              onChange={setIface}
              options={data.network.map((r) => [r.name, r.name])}
            />
          </div>
          {chart(["rx", "tx"])}
        </div>
        <h3 className="font-medium">Taskprocessors do Asterisk</h3>
        {data.taskprocessors ? (
          <>
            <p className="text-sm">
              {data.taskprocessors.count} processadores · {data.taskprocessors.queued} pendentes ·
              pico {data.taskprocessors.peak} · {data.taskprocessors.over} no limite superior
            </p>
            <p className="text-xs text-muted-foreground">
              Última coleta AMI:{" "}
              {data.taskprocessors.sampledAt
                ? new Date(data.taskprocessors.sampledAt).toLocaleString("pt-BR")
                : "—"}{" "}
              · Pico histórico informado pelo Asterisk
            </p>
            {chart(["queued"], taskHistory)}
            <details>
              <summary className="cursor-pointer text-sm">
                Detalhes ({data.taskprocessors.rows.length} de {data.taskprocessors.count} filas)
              </summary>
              <div className="my-2 max-w-sm">
                <FilterSearch
                  placeholder="Pesquisar processador"
                  value={taskSearch}
                  onChange={(v) => {
                    setTaskSearch(v);
                    setTaskPage(1);
                  }}
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr>
                      {[
                        "Processador",
                        "Processadas",
                        "Pendentes",
                        "Pico",
                        "Limite superior",
                        "Saturação atual",
                      ].map((l) => (
                        <th key={l} className="p-2">
                          {l}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice((currentPage - 1) * 20, currentPage * 20).map((r) => (
                      <tr key={r.name} className="border-t">
                        <td className="p-2">{r.name}</td>
                        <td>{r.processed}</td>
                        <td>{r.queued}</td>
                        <td>{r.peak}</td>
                        <td>{r.high}</td>
                        <td>{r.high > 0 ? <Meter value={(100 * r.queued) / r.high} /> : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center gap-3 mt-2">
                <Button
                  variant="outline"
                  disabled={currentPage <= 1}
                  onClick={() => setTaskPage(currentPage - 1)}
                >
                  Anterior
                </Button>
                <span className="text-xs">
                  {currentPage} / {pages} · {filtered.length} filas
                </span>
                <Button
                  variant="outline"
                  disabled={currentPage >= pages}
                  onClick={() => setTaskPage(currentPage + 1)}
                >
                  Próxima
                </Button>
              </div>
            </details>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Consulta AMI indisponível.</p>
        )}
      </CardContent>
    </Card>
  );
}
function AlertScenario() {
  const run = useServerFn(simulateDiagnosticAlerts);
  const q = useQuery({
    queryKey: ["alert-scenario"],
    queryFn: () => run(),
    enabled: false,
    retry: false,
  });
  return (
    <Card className="min-w-0 shadow-sm">
      <CardHeader className="p-4">
        <CardTitle>Simulador de incidentes DEV</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 p-4 pt-0">
        <p className="text-sm">Cenário sintético, SQLite em memória, sem notificações reais.</p>
        <Button disabled={q.isFetching} onClick={() => q.refetch()}>
          Executar ciclo completo
        </Button>
        {q.isError && <p role="alert">Falha na simulação.</p>}
        {q.data?.steps.map((s) => (
          <div key={s.label} className="border rounded p-2">
            <strong>{s.label}</strong>
            {[...s.active, ...s.history].map((x) => (
              <p key={x.id}>
                {x.label} · {x.severity === "critical" ? "Crítico" : "Atenção"} ·{" "}
                {x.resolvedAt ? "Resolvido" : "Ativo"} ·{" "}
                {x.acknowledgedAt ? "Reconhecido" : "Não reconhecido"}
              </p>
            ))}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
function AlertsPanel({
  data,
  stale,
  refresh,
}: {
  data: AlertsSnapshot;
  stale: boolean;
  refresh: () => void;
}) {
  const [severity, setSeverity] = useState("all"),
    [status, setStatus] = useState("active"),
    [search, setSearch] = useState(""),
    [period, setPeriod] = useState("all"),
    [page, setPage] = useState(1),
    [busy, setBusy] = useState<number | null>(null),
    [error, setError] = useState("");
  const ack = useServerFn(acknowledgeDiagnosticAlert);
  const rows = [...data.active, ...data.history]
    .filter(
      (r) =>
        (status === "all" || (status === "resolved" ? !!r.resolvedAt : !r.resolvedAt)) &&
        (severity === "all" || r.severity === severity) &&
        (period === "all" || r.startedAt >= Date.now() - Number(period) * 86400000) &&
        (r.label + " " + r.key).toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) => b.startedAt - a.startedAt);
  const pages = Math.max(1, Math.ceil(rows.length / 20)),
    current = Math.min(page, pages);
  const date = (v: number) => new Date(v).toLocaleString("pt-BR");
  const acknowledge = async (id: number) => {
    setBusy(id);
    setError("");
    try {
      const result = await ack({ data: { id } });
      if (result.persistence !== "online")
        setError("Reconhecido em memória; persistência indisponível.");
      refresh();
    } catch {
      setError("Não foi possível reconhecer o incidente.");
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card className="min-w-0 shadow-sm">
      <CardHeader className="p-4">
        <CardTitle className="text-base">Central de alertas</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0">
        <p className="text-sm">
          {!data.enabled
            ? "Monitoramento desativado"
            : stale || data.lastErrorAt || !data.sampledAt || Date.now() - data.sampledAt > 120000
              ? "Monitoramento sem amostra recente"
              : "Monitoramento ativo em segundo plano"}{" "}
          · SQLite:{" "}
          {data.persistence === "online"
            ? "Disponível"
            : data.persistence === "inactive"
              ? "Inativo"
              : "Indisponível"}{" "}
        </p>
        {data.notifications && (
          <p className="text-xs text-muted-foreground">
            Notificações:{" "}
            {data.notifications.enabled
              ? data.notifications.channels.join(", ") || "Sem destino válido"
              : "Desativadas"}{" "}
            · enviadas {data.notifications.sent} · falhas {data.notifications.failed} · descartadas{" "}
            {data.notifications.dropped}
          </p>
        )}
        {data.sampledAt && (
          <p className="text-xs text-muted-foreground">
            Última análise: {date(data.sampledAt)} · Histórico de até 200 incidentes resolvidos / 30
            dias.
          </p>
        )}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {[
            ["Ativos", data.activeCount],
            ["Críticos (exibidos)", data.active.filter((r) => r.severity === "critical").length],
            ["Atenção (exibidos)", data.active.filter((r) => r.severity === "warning").length],
            ["Resolvidos", data.history.length],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg bg-muted/40 p-3">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p
                className={
                  "text-xl font-semibold tabular-nums " +
                  (String(label).startsWith("Críticos")
                    ? "text-red-600"
                    : String(label).startsWith("Atenção")
                      ? "text-amber-600"
                      : label === "Resolvidos"
                        ? "text-emerald-600"
                        : "")
                }
              >
                {value}
              </p>
            </div>
          ))}
        </div>
        {data.activeCount > data.active.length && (
          <p>Exibindo apenas os primeiros {data.active.length} incidentes ativos.</p>
        )}
        <div className="grid gap-2 rounded-lg bg-muted/30 p-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_150px_190px_160px]">
          <FilterSearch
            placeholder="Buscar origem"
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
          />
          <DiagnosticSelect
            label="Situação"
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={[
              ["active", "Ativos"],
              ["resolved", "Resolvidos"],
              ["all", "Todos"],
            ]}
          />
          <DiagnosticSelect
            label="Gravidade"
            value={severity}
            onChange={(v) => {
              setSeverity(v);
              setPage(1);
            }}
            options={[
              ["all", "Todas as gravidades"],
              ["critical", "Crítico"],
              ["warning", "Atenção"],
            ]}
          />
          <DiagnosticSelect
            label="Período"
            value={period}
            onChange={(v) => {
              setPeriod(v);
              setPage(1);
            }}
            options={[
              ["all", "Todo período"],
              ["1", "Últimas 24h"],
              ["7", "Últimos 7 dias"],
              ["30", "Últimos 30 dias"],
            ]}
          />
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {!rows.length ? (
          <p className="text-muted-foreground">Nenhum incidente neste filtro.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  {[
                    "Incidente",
                    "Gravidade",
                    "Início",
                    "Última leitura / recuperação",
                    "Valor / pico",
                    "Duração",
                    "Reconhecimento",
                  ].map((x) => (
                    <th key={x} className="text-left p-2">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice((current - 1) * 20, current * 20).map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="p-2">{r.label}</td>
                    <td>
                      <Badge variant={r.severity === "critical" ? "destructive" : "secondary"}>
                        {r.severity === "critical" ? "Crítico" : "Atenção"}
                      </Badge>
                    </td>
                    <td>{date(r.startedAt)}</td>
                    <td>{date(r.resolvedAt ?? r.lastSeenAt)}</td>
                    <td>
                      {r.value.toFixed(2)} / {r.peak.toFixed(2)}
                    </td>
                    <td>
                      {duration(
                        (r.durationMs ??
                          Math.max(0, (data.sampledAt ?? r.lastSeenAt) - r.startedAt)) / 1000,
                      )}
                    </td>
                    <td>
                      {r.acknowledgedAt ? (
                        date(r.acknowledgedAt)
                      ) : r.resolvedAt ? (
                        "—"
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null || stale}
                          onClick={() => acknowledge(r.id)}
                        >
                          Reconhecer
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex gap-2 items-center">
          <Button
            size="sm"
            variant="outline"
            disabled={current <= 1}
            onClick={() => setPage(current - 1)}
          >
            Anterior
          </Button>
          <span className="text-xs">
            {current} / {pages}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={current >= pages}
            onClick={() => setPage(current + 1)}
          >
            Próxima
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
function DiagnosticsPage() {
  const [tab, setTab] = useState("overview");
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [type, setType] = useState("all"),
    [quality, setQuality] = useState("all");
  const fetch = useServerFn(getDiagnostics);
  const query = useQuery({
    queryKey: ["admin-diagnostics", page, search, type, quality],
    queryFn: () => fetch({ data: { page, search, type, quality } }),
    refetchInterval: 15000,
    retry: false,
  });
  const d = query.data;
  const stale = query.isError;
  const services = d
    ? [
        { name: "PABX Agent", status: d.agent.status, detail: duration(d.agent.uptimeSeconds) },
        {
          name: "Asterisk / AMI",
          status: d.asterisk.status,
          detail: [d.asterisk.startupDate, d.asterisk.startupTime].filter(Boolean).join(" "),
        },
        { name: "ARI REST", status: d.ari?.status ?? "unavailable", detail: ms(d.ari?.latencyMs) },
        { name: "ARI WebSocket", status: d.ari?.websocketStatus ?? "unknown", detail: "" },
        { name: "MariaDB", status: d.database.status, detail: ms(d.database.latencyMs) },
      ]
    : [];
  const sampleAlerts = d
    ? [
        d.asterisk.status !== "online"
          ? "Sem resposta válida do AMI. Verifique conexão e permissões."
          : null,
        d.database.status !== "online" ? "Consulta de teste ao banco indisponível." : null,
        d.system.cpuPercent != null && d.system.cpuPercent >= 90
          ? "CPU acima de 90% nesta amostra."
          : null,
        d.system.disk &&
        d.system.disk.totalBytes > 0 &&
        d.system.disk.availableBytes / d.system.disk.totalBytes < 0.1
          ? "Menos de 10% de espaço disponível em /."
          : null,
        d.ari.status !== "online" ? "ARI REST indisponível." : null,
        d.ari.websocketStatus !== "online" ? "WebSocket ARI não confirmado." : null,
        d.media?.summary.counts.critical > 0
          ? d.media.summary.counts.critical + " canais com qualidade crítica."
          : null,
        d.trunks.rows.some((t) => t.contacts.some((c) => c.status === "Unreachable"))
          ? "Há contatos SIP indisponíveis."
          : null,
      ].filter((v): v is string => v !== null)
    : [];
  const mem =
    d && d.system.memoryTotalBytes > 0
      ? 100 * (1 - d.system.memoryFreeBytes / d.system.memoryTotalBytes)
      : null;
  const disk =
    d?.system.disk && d.system.disk.totalBytes > 0
      ? 100 * (1 - d.system.disk.availableBytes / d.system.disk.totalBytes)
      : null;
  const active = d?.alerts?.activeCount ?? 0;
  return (
    <div className="min-w-0 space-y-4 p-2 md:p-3 [&_table]:tabular-nums [&_thead]:bg-muted/40 [&_thead_th]:font-medium [&_thead_th]:text-muted-foreground [&_th]:px-3 [&_th]:py-2.5 [&_td]:px-3 [&_td]:py-2.5 [&_tbody_tr:hover]:bg-muted/20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold">
            <Activity className="h-5 w-5" />
            Central de Diagnóstico
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Monitoramento operacional e incidentes do PABX.
          </p>
          {d && (
            <p className="mt-1 text-xs text-muted-foreground">
              {d.system.hostname} · Última coleta: {new Date(d.sampledAt).toLocaleString("pt-BR")} ·
              atualização a cada 15 s
            </p>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
        >
          <RefreshCw className={"mr-2 h-4 w-4 " + (query.isFetching ? "animate-spin" : "")} />
          Atualizar
        </Button>
      </div>
      {query.isLoading && (
        <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          Coletando métricas…
        </p>
      )}
      {stale && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          Falha ao atualizar.{" "}
          {d ? "Exibindo última amostra, não dados em tempo real." : "Diagnóstico indisponível."}
        </p>
      )}
      {d && (
        <Tabs value={tab} onValueChange={setTab} className="min-w-0">
          <div className="overflow-x-auto rounded-lg border bg-card p-1">
            <TabsList className="h-auto min-w-max justify-start gap-1 bg-transparent p-0">
              {[
                { key: "overview", label: "Visão geral", icon: LayoutDashboard },
                { key: "incidents", label: "Incidentes", icon: BellRing },
                { key: "telephony", label: "Telefonia", icon: PhoneCall },
                { key: "infra", label: "Infraestrutura", icon: Server },
                { key: "database", label: "Banco de dados", icon: Database },
                ...(d.simulationEnabled
                  ? [{ key: "sim", label: "Simulador DEV", icon: FlaskConical }]
                  : []),
              ].map(({ key, label, icon: Icon }) => (
                <TabsTrigger
                  key={key}
                  value={key}
                  className="gap-2 rounded-md px-3 py-2 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-none"
                >
                  <Icon className="h-4 w-4" />
                  {label}
                  {key === "incidents" && active > 0 && (
                    <span className="rounded-full bg-destructive px-1.5 text-xs text-white">
                      {active}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <TabsContent value="overview" className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {[
                {
                  label: "CPU do host",
                  value: d.system.cpuPercent == null ? "—" : d.system.cpuPercent + "%",
                  detail: d.system.logicalCpus + " CPUs lógicas",
                  meter: d.system.cpuPercent,
                  icon: Cpu,
                },
                {
                  label: "Memória do host",
                  value: gib(d.system.memoryTotalBytes - d.system.memoryFreeBytes),
                  detail: "Total " + gib(d.system.memoryTotalBytes) + " · inclui cache",
                  meter: mem,
                  icon: MemoryStick,
                },
                {
                  label: "Disco /",
                  value: d.system.disk ? gib(d.system.disk.availableBytes) : "—",
                  detail: d.system.disk
                    ? "Disponível de " + gib(d.system.disk.totalBytes)
                    : "Sem leitura",
                  meter: disk,
                  icon: HardDrive,
                },
                {
                  label: "Chamadas ativas",
                  value: d.asterisk.activeCalls ?? "—",
                  detail: "AMI CoreStatus",
                  meter: null,
                  icon: PhoneCall,
                },
              ].map(({ label, value, detail, meter, icon: Icon }) => (
                <Card key={label} className="min-w-0 shadow-sm">
                  <CardContent className="space-y-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-muted-foreground">{label}</p>
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </div>
                    <p className="text-xl font-semibold tabular-nums">{value}</p>
                    <p className="text-xs text-muted-foreground">{detail}</p>
                    <Meter value={meter} />
                  </CardContent>
                </Card>
              ))}
            </div>
            <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <Card className="min-w-0 shadow-sm">
                <CardHeader className="p-4">
                  <CardTitle className="text-base">Disponibilidade dos serviços</CardTitle>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <div className="divide-y">
                    {services.map((s) => (
                      <div
                        key={s.name}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-0"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{s.name}</p>
                          {s.detail && <p className="text-xs text-muted-foreground">{s.detail}</p>}
                        </div>
                        <State status={stale ? "stale" : s.status} />
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">
                    Uptime do host: {duration(d.system.uptimeSeconds)}
                  </p>
                </CardContent>
              </Card>
              <Card className="min-w-0 shadow-sm">
                <CardHeader className="p-4">
                  <CardTitle className="text-base">Incidentes e telefonia</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 p-4 pt-0">
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      ["Incidentes ativos", d.alerts ? active : "—"],
                      [
                        "Críticos (exibidos)",
                        d.alerts
                          ? d.alerts.active.filter((r) => r.severity === "critical").length
                          : "—",
                      ],
                      ["Canais ativos", d.ari?.channels ?? "—"],
                      ["Bridges ativas", d.ari?.bridges ?? "—"],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-lg bg-muted/40 p-3">
                        <p className="text-xs text-muted-foreground">{label}</p>
                        <p
                          className={
                            "mt-1 text-xl font-semibold tabular-nums " +
                            (label === "Críticos (exibidos)" && Number(value) > 0
                              ? "text-red-600"
                              : "")
                          }
                        >
                          {value}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {!d.alerts?.enabled
                      ? "Monitoramento de incidentes desativado ou indisponível"
                      : stale ||
                          !d.alerts.sampledAt ||
                          Date.now() - d.alerts.sampledAt > 120000 ||
                          d.alerts.lastErrorAt
                        ? "Monitoramento sem amostra recente"
                        : "Monitoramento em segundo plano ativo"}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setTab("incidents")}
                    className="w-full"
                  >
                    Ver incidentes
                  </Button>
                </CardContent>
              </Card>
            </div>
            {sampleAlerts.length > 0 && (
              <Card className="border-amber-500/40 shadow-sm">
                <CardContent className="space-y-2 p-4">
                  <p className="text-sm font-medium text-amber-600">
                    Alertas da amostra · {sampleAlerts.length}
                  </p>
                  {sampleAlerts.map((message) => (
                    <p key={message} className="text-sm">
                      {message}
                    </p>
                  ))}
                  <p className="text-xs text-muted-foreground">
                    Alertas pontuais, não incidentes confirmados.
                  </p>
                </CardContent>
              </Card>
            )}
            <LatencyHistory history={d.history} />
            <DiagnosticMetricsExport />
          </TabsContent>
          <TabsContent value="incidents" className="mt-4 space-y-4">
            {d.alerts ? (
              <AlertsPanel
                data={d.alerts}
                stale={stale}
                refresh={() => {
                  void query.refetch();
                }}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Monitoramento de incidentes indisponível.
              </p>
            )}
            <Card className="shadow-sm">
              <CardHeader className="p-4">
                <CardTitle className="text-base">Alertas da amostra</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 p-4 pt-0">
                {sampleAlerts.length ? (
                  sampleAlerts.map((message) => (
                    <p key={message} className="text-sm text-amber-600">
                      {message}
                    </p>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Nenhum alerta pontual nesta amostra.
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Ausência de alertas não confirma qualidade completa.
                </p>
              </CardContent>
            </Card>
            <DiagnosticAlertPolicy />
          </TabsContent>
          <TabsContent value="telephony" className="mt-4 space-y-4">
            <MediaQuality
              media={d.media}
              {...{ page, setPage, search, setSearch, type, setType, quality, setQuality }}
            />
            <TrunkMonitorPanel trunks={d.trunks} stale={stale} />
          </TabsContent>
          <TabsContent value="infra" className="mt-4">
            {d.infrastructure ? (
              <InfrastructurePanel data={d.infrastructure} total={d.system.memoryTotalBytes} />
            ) : (
              <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
                Coleta de infraestrutura indisponível.
              </p>
            )}
          </TabsContent>
          <TabsContent value="database" className="mt-4">
            {d.databaseDetails ? (
              <DatabasePanel data={d.databaseDetails} />
            ) : (
              <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
                Coleta de MariaDB e ODBC indisponível.
              </p>
            )}
          </TabsContent>
          {d.simulationEnabled && (
            <TabsContent value="sim" className="mt-4 space-y-4">
              <AlertScenario />
              <SimulationPanel />
            </TabsContent>
          )}
        </Tabs>
      )}
    </div>
  );
}
