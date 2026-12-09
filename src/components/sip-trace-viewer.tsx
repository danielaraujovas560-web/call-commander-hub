import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Copy,
  Check,
  RefreshCw,
  Radio,
  Search,
  Network,
  ArrowRight,
  FileCode2,
  X,
} from "lucide-react";
import type { SipCallSummary, SipPacket } from "@/lib/siptrace.functions";

interface SipTraceViewerProps {
  serverIp?: string;
  calls: SipCallSummary[];
  selectedCall: SipCallSummary | null;
  onSelectCall: (call: SipCallSummary | null) => void;
  packets: SipPacket[];
  loadingCalls?: boolean;
  loadingPackets?: boolean;
  live: boolean;
  onToggleLive: () => void;
  onRefresh: () => void;
  search: string;
  onSearchChange: (val: string) => void;
}

function getMethodColor(method: string) {
  if (method.startsWith("2")) return "#16a34a";
  if (method.startsWith("1")) return "#d97706";
  if (method.startsWith("4") || method.startsWith("5") || method.startsWith("6")) return "#dc2626";
  if (method === "BYE" || method === "CANCEL") return "#9333ea";
  return "#2563eb";
}

function formatTimeUsec(tsUsec: string) {
  const big = BigInt(tsUsec || "0");
  const ms = Number(big / 1000n);
  const usecRem = Number(big % 1000n)
    .toString()
    .padStart(3, "0");
  const d = new Date(ms);
  const hh = d.getHours().toString().padStart(2, "0");
  const mm = d.getMinutes().toString().padStart(2, "0");
  const ss = d.getSeconds().toString().padStart(2, "0");
  const mmm = d.getMilliseconds().toString().padStart(3, "0");
  return `${hh}:${mm}:${ss}.${mmm}${usecRem}`;
}

function formatDurationMs(inicioUsec: string, fimUsec: string) {
  try {
    const diffMs = Number(BigInt(fimUsec || "0") - BigInt(inicioUsec || "0")) / 1000;
    if (diffMs < 1000) return `${diffMs.toFixed(0)} ms`;
    return `${(diffMs / 1000).toFixed(2)} s`;
  } catch {
    return "-";
  }
}

function parseSipAndSdp(rawSip: string) {
  const [sipPart = "", ...sdpParts] = rawSip.split(/\r?\n\r?\n/);
  const sdpRaw = sdpParts.join("\n\n").trim();

  const sipLines = sipPart.split(/\r?\n/).filter(Boolean);
  const startLine = sipLines[0] || "";
  const headers: { name: string; value: string }[] = [];

  for (const line of sipLines.slice(1)) {
    const idx = line.indexOf(":");
    if (idx > 0) {
      headers.push({
        name: line.slice(0, idx).trim(),
        value: line.slice(idx + 1).trim(),
      });
    }
  }

  // Extrai informações legíveis do SDP (IP de mídia, porta RTP, codecs)
  const sdpLines = sdpRaw ? sdpRaw.split(/\r?\n/).filter(Boolean) : [];
  let connectionIp = "";
  let mediaAudio = "";
  const codecs: string[] = [];

  for (const l of sdpLines) {
    if (l.startsWith("c=IN IP4 ")) connectionIp = l.replace("c=IN IP4 ", "").trim();
    if (l.startsWith("m=audio ")) mediaAudio = l.replace("m=audio ", "").trim();
    if (l.startsWith("a=rtpmap:")) codecs.push(l.replace("a=rtpmap:", "").trim());
  }

  return {
    startLine,
    headers,
    hasSdp: sdpRaw.length > 0,
    sdpRaw,
    connectionIp,
    mediaAudio,
    codecs,
  };
}

const ASTERISK_PORTS = new Set([5060, 5061, 8088, 8089]);

function getHostFallbackIp(serverIp?: string) {
  if (serverIp && serverIp !== "127.0.0.1" && serverIp !== "::1") return serverIp;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) && host !== "127.0.0.1") {
      return host;
    }
  }
  return "127.0.0.1";
}

function buildPbxEndpoints(
  packets: {
    src_ip: string;
    src_port: number;
    dst_ip?: string;
    dst_port?: number;
    raw_sip: string;
  }[],
  serverIp?: string,
) {
  const pbxEndpoints = new Set<string>();
  const pbxIps = new Set<string>();
  let primaryPbxIp = getHostFallbackIp(serverIp);
  let primaryPbxPort = 5060;
  let locked5060 = false;

  if (primaryPbxIp !== "127.0.0.1") {
    pbxIps.add(primaryPbxIp);
  }

  for (const pkt of packets) {
    const srcIp = String(pkt.src_ip || "").trim();
    const srcPort = Number(pkt.src_port);
    const dstIp = String(pkt.dst_ip || "").trim();
    const dstPort = Number(pkt.dst_port);

    if ((srcIp === "127.0.0.1" || srcIp === "::1") && ASTERISK_PORTS.has(srcPort)) {
      pbxEndpoints.add(`${srcIp}:${srcPort}`);
    }
    if ((dstIp === "127.0.0.1" || dstIp === "::1") && ASTERISK_PORTS.has(dstPort)) {
      pbxEndpoints.add(`${dstIp}:${dstPort}`);
    }

    // Quando um pacote externo chega na porta SIP do servidor (ex: sem NAT, IP público direto)
    if (
      dstIp &&
      dstIp !== "127.0.0.1" &&
      dstIp !== "::1" &&
      ASTERISK_PORTS.has(dstPort) &&
      srcIp !== dstIp &&
      !/^(?:User-Agent|Server):\s*Asterisk/im.test(pkt.raw_sip || "")
    ) {
      pbxIps.add(dstIp);
      pbxEndpoints.add(`${dstIp}:${dstPort}`);
      primaryPbxIp = dstIp;
    }

    if (/^(?:User-Agent|Server):\s*Asterisk/im.test(pkt.raw_sip || "")) {
      pbxEndpoints.add(`${srcIp}:${srcPort}`);
      if (srcIp !== "127.0.0.1" && srcIp !== "::1") {
        pbxIps.add(srcIp);
        primaryPbxIp = srcIp;
        if (srcPort === 5060) {
          primaryPbxPort = 5060;
          locked5060 = true;
        } else if (!locked5060 && ASTERISK_PORTS.has(srcPort)) {
          primaryPbxPort = srcPort;
        }
      }
    }
  }

  return { pbxEndpoints, pbxIps, primaryPbxLabel: `${primaryPbxIp}:${primaryPbxPort}` };
}

function getDiagramNode(
  ip: string,
  port: number,
  pbxInfo: { pbxEndpoints: Set<string>; pbxIps: Set<string>; primaryPbxLabel: string },
) {
  const cleanIp = String(ip || "").trim();
  const numPort = Number(port);
  const ep = `${cleanIp}:${numPort}`;

  if (
    pbxInfo.pbxEndpoints.has(ep) ||
    ((cleanIp === "127.0.0.1" || cleanIp === "::1") && ASTERISK_PORTS.has(numPort)) ||
    (pbxInfo.pbxIps.has(cleanIp) && ASTERISK_PORTS.has(numPort))
  ) {
    return pbxInfo.primaryPbxLabel;
  }

  return ep;
}

export function SipTraceViewer({
  calls,
  selectedCall,
  onSelectCall,
  packets,
  loadingCalls,
  loadingPackets,
  live,
  onToggleLive,
  onRefresh,
  search,
  onSearchChange,
  serverIp,
}: SipTraceViewerProps) {
  const [typeFilter, setTypeFilter] = useState<"ALL" | "INVITE" | "REGISTER" | "OPTIONS">("INVITE");
  const [inspectedPacket, setInspectedPacket] = useState<SipPacket | null>(null);
  const [copied, setCopied] = useState(false);

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return calls.filter((c) => {
      const m = (c.metodo_inicial || "").toUpperCase();
      if (typeFilter !== "ALL" && !m.includes(typeFilter)) return false;
      if (!q) return true;
      return (
        (c.caller || "").toLowerCase().includes(q) ||
        (c.callee || "").toLowerCase().includes(q) ||
        (c.origem || "").toLowerCase().includes(q) ||
        (c.destino || "").toLowerCase().includes(q) ||
        (c.call_id || "").toLowerCase().includes(q)
      );
    });
  }, [calls, typeFilter, search]);

  const pbxInfo = useMemo(() => buildPbxEndpoints(packets, serverIp), [packets, serverIp]);

  const nodes = useMemo(() => {
    const set = new Set<string>();
    packets.forEach((p) => {
      set.add(getDiagramNode(p.src_ip, p.src_port, pbxInfo));
      set.add(getDiagramNode(p.dst_ip, p.dst_port, pbxInfo));
    });
    return Array.from(set);
  }, [packets, pbxInfo]);

  const parsedPacket = useMemo(() => {
    return inspectedPacket ? parseSipAndSdp(inspectedPacket.raw_sip) : null;
  }, [inspectedPacket]);

  const colWidth = 250;
  const rowHeight = 58;
  const headerHeight = 64;
  const svgWidth = Math.max(nodes.length * colWidth, 680);
  const svgHeight = headerHeight + packets.length * rowHeight + 36;

  function handleCopy(text: string) {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="space-y-3">
      {/* Barra de filtros e pesquisa */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 border rounded-lg bg-card">
        <div className="relative flex-1 min-w-[260px] max-w-md">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Pesquisar número que ligou, destino, IP, Call-ID..."
            className="pl-9 h-9 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(["INVITE", "REGISTER", "OPTIONS", "ALL"] as const).map((t) => (
            <Button
              key={t}
              type="button"
              size="sm"
              variant={typeFilter === t ? "default" : "outline"}
              className="h-8 px-3 text-xs"
              onClick={() => setTypeFilter(t)}
            >
              {t === "ALL" ? "Todos" : t === "INVITE" ? "Chamadas (INVITE)" : t}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={live ? "default" : "outline"}
            className={
              live ? "bg-emerald-600 hover:bg-emerald-700 text-white h-8 text-xs" : "h-8 text-xs"
            }
            onClick={onToggleLive}
          >
            <Radio className="mr-1.5 h-3.5 w-3.5" />
            {live ? "Ao vivo" : "Pausado"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2.5"
            onClick={onRefresh}
            title="Atualizar agora"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingCalls ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Tabela ampla de chamadas */}
      <div className="border rounded-lg bg-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[110px]">Horário</TableHead>
              <TableHead className="w-[170px]">Tipo / Status</TableHead>
              <TableHead>Quem mandou (Origem)</TableHead>
              <TableHead>Para onde foi (Destino)</TableHead>
              <TableHead className="w-[140px]">Fluxo</TableHead>
              <TableHead className="w-[100px]">Duração</TableHead>
              <TableHead className="w-[120px] text-right">Trace</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredCalls.map((c) => (
              <TableRow
                key={c.call_id}
                className="cursor-pointer hover:bg-muted/50"
                onClick={() => onSelectCall(c)}
              >
                <TableCell className="font-mono text-xs whitespace-nowrap">
                  {formatTimeUsec(c.inicio_usec).slice(0, 8)}
                </TableCell>

                <TableCell>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="font-bold text-xs"
                      style={{ color: getMethodColor(c.metodo_inicial) }}
                    >
                      {c.metodo_inicial}
                    </span>
                    <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0">
                      {c.ultimo_status}
                    </Badge>
                  </div>
                </TableCell>

                <TableCell>
                  <div className="font-semibold text-sm">{c.caller || "-"}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{c.origem}</div>
                </TableCell>

                <TableCell>
                  <div className="font-semibold text-sm flex items-center gap-1.5">
                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span>{c.callee || "-"}</span>
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">{c.destino}</div>
                </TableCell>

                <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                  {c.pernas && c.pernas > 1 ? (
                    <Badge variant="secondary" className="text-[11px]">
                      {c.pernas} pernas · {c.pacotes} msgs
                    </Badge>
                  ) : (
                    <span>{c.pacotes} msgs</span>
                  )}
                </TableCell>

                <TableCell className="font-mono text-xs text-muted-foreground whitespace-nowrap">
                  {formatDurationMs(c.inicio_usec, c.fim_usec)}
                </TableCell>

                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectCall(c);
                    }}
                  >
                    <Network className="mr-1.5 h-3.5 w-3.5" />
                    Abrir Grep
                  </Button>
                </TableCell>
              </TableRow>
            ))}

            {!loadingCalls && filteredCalls.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center text-sm text-muted-foreground">
                  Nenhuma sinalização SIP encontrada para o filtro atual.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Modal 1: Diagrama de Sequência (sngrep) em tela ampla */}
      <Dialog
        open={Boolean(selectedCall)}
        onOpenChange={(open) => {
          if (!open) {
            if (inspectedPacket) {
              setInspectedPacket(null);
              return;
            }
            onSelectCall(null);
          }
        }}
      >
        <DialogContent className="max-w-6xl w-[95vw] h-[88vh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-5 py-3.5 border-b shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <div>
                <DialogTitle className="flex items-center gap-2 text-base">
                  <span>Fluxo SIP:</span>
                  <span className="font-mono text-primary">
                    {selectedCall?.caller || selectedCall?.origem}
                  </span>
                  <ArrowRight className="h-4 w-4 text-muted-foreground" />
                  <span className="font-mono text-primary">
                    {selectedCall?.callee || selectedCall?.destino}
                  </span>
                </DialogTitle>
                <DialogDescription className="font-mono text-xs mt-0.5">
                  LinkedID / Call-ID: {selectedCall?.call_id} · Clique em qualquer mensagem (INVITE,
                  183, 200 OK...) para abrir os cabeçalhos SIP e SDP
                </DialogDescription>
              </div>
              <Badge variant="secondary" className="text-xs">
                {packets.length} pacotes capturados
              </Badge>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-auto p-5 bg-muted/20 flex justify-center">
            {loadingPackets && packets.length === 0 ? (
              <div className="self-center text-sm text-muted-foreground">
                Carregando diagrama SIP...
              </div>
            ) : (
              <svg
                width={svgWidth}
                height={svgHeight}
                className="rounded-lg border bg-background shadow-sm shrink-0"
              >
                <defs>
                  <marker
                    id="sip-arrow-modal"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" />
                  </marker>
                </defs>

                {nodes.map((node, idx) => {
                  const x = idx * colWidth + colWidth / 2;
                  return (
                    <g key={node}>
                      <rect
                        x={x - 105}
                        y={12}
                        width={210}
                        height={34}
                        rx={6}
                        className="fill-muted stroke-border"
                      />
                      <text
                        x={x}
                        y={33}
                        textAnchor="middle"
                        className="fill-foreground"
                        fontSize={12}
                        fontWeight="600"
                        fontFamily="monospace"
                      >
                        {node}
                      </text>
                      <line
                        x1={x}
                        y1={46}
                        x2={x}
                        y2={svgHeight - 14}
                        className="stroke-border"
                        strokeDasharray="4 4"
                      />
                    </g>
                  );
                })}

                {packets.map((pkt, i) => {
                  const srcIdx = nodes.indexOf(getDiagramNode(pkt.src_ip, pkt.src_port, pbxInfo));
                  const dstIdx = nodes.indexOf(getDiagramNode(pkt.dst_ip, pkt.dst_port, pbxInfo));
                  const x1 = srcIdx * colWidth + colWidth / 2;
                  const x2 = dstIdx * colWidth + colWidth / 2;
                  const isSelfLoop = srcIdx === dstIdx;
                  const y = headerHeight + i * rowHeight + 26;
                  const color = getMethodColor(pkt.method);
                  const hasSdp =
                    pkt.raw_sip.includes("\r\n\r\nv=") || pkt.raw_sip.includes("\n\nv=");

                  const deltaMs =
                    i === 0
                      ? "0.000 ms"
                      : `${(Number(BigInt(pkt.ts_usec) - BigInt(packets[i - 1].ts_usec)) / 1000).toFixed(3)} ms`;

                  const midX = (x1 + x2) / 2;

                  return (
                    <g
                      key={pkt.id ?? `${pkt.ts_usec}-${i}`}
                      onClick={() => setInspectedPacket(pkt)}
                      className="cursor-pointer group"
                    >
                      <rect
                        x={10}
                        y={y - 23}
                        width={svgWidth - 20}
                        height={44}
                        rx={6}
                        className="fill-transparent group-hover:fill-muted/70 transition-colors"
                      />
                      {isSelfLoop ? (
                        <path
                          d={`M ${x1} ${y - 10} C ${x1 + 46} ${y - 10}, ${x1 + 46} ${y + 10}, ${x1 + 4} ${y + 10}`}
                          fill="none"
                          stroke={color}
                          strokeWidth={2}
                          markerEnd="url(#sip-arrow-modal)"
                          style={{ color }}
                        />
                      ) : (
                        <line
                          x1={x1}
                          y1={y}
                          x2={x2}
                          y2={y}
                          stroke={color}
                          strokeWidth={2}
                          markerEnd="url(#sip-arrow-modal)"
                          style={{ color }}
                        />
                      )}
                      <text
                        x={midX}
                        y={y - 7}
                        textAnchor="middle"
                        fill={color}
                        fontSize={12}
                        fontWeight="bold"
                        fontFamily="monospace"
                      >
                        {pkt.method} {hasSdp ? "(SDP)" : ""}
                      </text>
                      <text
                        x={midX}
                        y={y + 14}
                        textAnchor="middle"
                        className="fill-muted-foreground"
                        fontSize={10.5}
                        fontFamily="monospace"
                      >
                        [{formatTimeUsec(pkt.ts_usec)}] +{deltaMs}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>

          {/* Camada 2: Inspeção detalhada do pacote clicado (fecha sem derrubar o Grep) */}
          {inspectedPacket && parsedPacket && (
            <div
              className="absolute inset-0 z-50 bg-background/80 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => setInspectedPacket(null)}
            >
              <div
                className="w-full max-w-3xl max-h-[82vh] bg-background border rounded-lg shadow-xl flex flex-col p-5 gap-3"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-2 border-b pb-3">
                  <div>
                    <div className="flex items-center gap-2 text-base font-semibold">
                      <FileCode2 className="h-4 w-4" />
                      <span style={{ color: getMethodColor(inspectedPacket.method) }}>
                        {inspectedPacket.method}
                      </span>
                      {parsedPacket.hasSdp && <Badge variant="secondary">Com SDP</Badge>}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground mt-1">
                      {inspectedPacket.src_ip}:{inspectedPacket.src_port} → {inspectedPacket.dst_ip}
                      :{inspectedPacket.dst_port} · {formatTimeUsec(inspectedPacket.ts_usec)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => handleCopy(inspectedPacket.raw_sip)}
                    >
                      {copied ? (
                        <Check className="mr-1.5 h-3.5 w-3.5" />
                      ) : (
                        <Copy className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      {copied ? "Copiado" : "Copiar Raw"}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      onClick={() => setInspectedPacket(null)}
                      title="Voltar ao diagrama"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <Tabs defaultValue="sip" className="flex-1 flex flex-col overflow-hidden">
                  <TabsList className="grid w-full grid-cols-3">
                    <TabsTrigger value="sip">
                      Cabeçalhos SIP ({parsedPacket.headers.length})
                    </TabsTrigger>
                    <TabsTrigger value="sdp" disabled={!parsedPacket.hasSdp}>
                      SDP {parsedPacket.hasSdp ? "(Mídia / Codecs)" : "(Sem SDP)"}
                    </TabsTrigger>
                    <TabsTrigger value="raw">Raw Completo</TabsTrigger>
                  </TabsList>

                  <TabsContent value="sip" className="flex-1 overflow-auto border rounded-md mt-2">
                    <div className="p-2.5 bg-muted/50 border-b font-mono text-xs font-semibold">
                      {parsedPacket.startLine}
                    </div>
                    <Table>
                      <TableBody>
                        {parsedPacket.headers.map((h, idx) => (
                          <TableRow key={`${h.name}-${idx}`}>
                            <TableCell className="font-mono text-xs font-semibold text-primary w-[190px] align-top">
                              {h.name}
                            </TableCell>
                            <TableCell className="font-mono text-xs break-all">{h.value}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TabsContent>

                  <TabsContent value="sdp" className="flex-1 overflow-auto space-y-3 mt-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 border rounded-md bg-muted/30 text-xs">
                      <div>
                        <span className="text-muted-foreground">IP RTP (c=): </span>
                        <span className="font-mono font-semibold">
                          {parsedPacket.connectionIp || "-"}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Porta / Mídia (m=): </span>
                        <span className="font-mono font-semibold">
                          {parsedPacket.mediaAudio || "-"}
                        </span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-muted-foreground">Codecs negociados: </span>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {parsedPacket.codecs.map((codec) => (
                            <Badge key={codec} variant="outline" className="font-mono text-[11px]">
                              {codec}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </div>

                    <pre className="p-3 border rounded-md bg-muted/20 font-mono text-xs whitespace-pre-wrap leading-relaxed">
                      {parsedPacket.sdpRaw}
                    </pre>
                  </TabsContent>

                  <TabsContent value="raw" className="flex-1 overflow-auto mt-2">
                    <pre className="p-3 border rounded-md bg-muted/20 font-mono text-xs whitespace-pre-wrap leading-relaxed">
                      {inspectedPacket.raw_sip}
                    </pre>
                  </TabsContent>
                </Tabs>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
