import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth/require-auth";
import { authenticatedAgentFetch } from "./agent.server";

type Status = "online" | "unavailable";
type RtcpSample = {
  at: number;
  rttMs: number | null;
  reports: {
    ssrc: string;
    fractionLostRaw: number | null;
    jitterTimestampUnits: number | null;
    cumulativeLost: number | null;
  }[];
};
export type MediaQualityLevel = "unknown" | "excellent" | "good" | "warning" | "poor" | "critical";
export type MediaMetrics = {
  rxJitterMs: number | null;
  txJitterMs: number | null;
  rxLossPercent: number | null;
  txLossPercent: number | null;
  rxPackets: number | null;
  txPackets: number | null;
  rxLost: number | null;
  txLost: number | null;
  rxDelta: number | null;
  txDelta: number | null;
  rxmes: number | null;
  txmes: number | null;
  hold: boolean | null;
  directMedia: boolean | null;
  mediaWarning: "rx" | "tx" | "both" | null;
};
export type MediaChannel = {
  metrics?: MediaMetrics;
  id: string;
  linkedid: string;
  channel: string;
  endpoint: string;
  kind: string;
  rx: RtcpSample | null;
  tx: RtcpSample | null;
  rttMs: number | null;
  lossPercent: number | null;
  jitterMs: number | null;
  codec: string | null;
  clockHz: number | null;
  quality: MediaQualityLevel;
};
export type MediaPage = {
  summary: {
    channels: number;
    counts: Record<MediaQualityLevel, number>;
    partial: number;
    averageRtt: number | null;
    conferences: number;
    sessions: number;
    topologyAvailable: boolean;
  };
  total: number;
  page: number;
  pageSize: number;
  sessions: {
    id: string;
    type: string;
    name: string;
    channels: MediaChannel[];
    channelCount: number;
    quality: MediaQualityLevel;
    rttMs: number | null;
    lossPercent: number | null;
    jitterMs?: number | null;
    partial?: number;
    missing: number;
  }[];
};
export type TrunkMonitor = {
  state: "up" | "down" | "unknown";
  history: { at: number; state: string; latencyMs: number | null }[];
  availability: number | null;
  knownSamples: number;
  unknownSamples: number;
  min: number | null;
  max: number | null;
  average: number | null;
  activeChannels: number | null;
  activeCalls?: number | null;
  peakCalls?: number | null;
  peakChannels: number | null;
  transitions: { at: number; state: string }[];
  flapping: boolean;
};
export type Infrastructure = {
  sampledAt: number;
  localAmi: boolean;
  memory: { available: number | null; swapTotal: number | null; swapFree: number | null };
  load: number[];
  processes: {
    service: string;
    pid: number | null;
    uptimeSeconds?: number | null;
    cpu?: number | null;
    rss?: number | null;
    threads?: number | null;
    fds?: number | null;
    fdLimit?: number | null;
  }[];
  network: {
    name: string;
    rxMbps: number | null;
    txMbps: number | null;
    rxErrors: number;
    txErrors: number;
    rxDrops: number;
    txDrops: number;
  }[];
  taskprocessors: {
    sampledAt?: number;
    count: number;
    queued: number;
    peak: number;
    over: number;
    rows: {
      name: string;
      processed: number;
      queued: number;
      peak: number;
      low: number;
      high: number;
    }[];
  } | null;
  history: {
    at: number;
    taskSampleAt?: number | null;
    queued?: number | null;
    processes: { service: string; cpu: number | null; rss: number | null }[];
    network: { name: string; rxMbps: number | null; txMbps: number | null }[];
  }[];
};
export type DatabaseDetails = {
  sampledAt: number;
  status: Record<string, number | null> | null;
  limit: number | null;
  qps: number | null;
  slowPerMinute?: number | null;
  abortedPerMinute?: number | null;
  pool?: {
    limit: number | null;
    total: number | null;
    free: number | null;
    busy: number | null;
    waiting: number | null;
  };
  sizeBytes: number | null;
  sizeSampledAt: number;
  odbc:
    | {
        name: string;
        dsn: string | null;
        active: number | null;
        limit: number | null;
        connected: boolean | null;
        cached?: number | null;
        cacheTotal?: number | null;
        cacheType?: string | null;
        logging?: boolean | null;
      }[]
    | null;
  history: {
    at: number;
    qps: number | null;
    slowPerMinute?: number | null;
    abortedPerMinute?: number | null;
    connected: number | null;
    running: number | null;
  }[];
};
export type Incident = {
  id: number;
  key: string;
  label: string;
  severity: "warning" | "critical";
  startedAt: number;
  confirmedAt: number;
  lastSeenAt: number;
  value: number;
  peak: number;
  threshold: number;
  resolvedAt?: number;
  durationMs?: number;
  acknowledgedAt?: number;
  acknowledgedBy?: string;
};
export type AlertsSnapshot = {
  notifications?: {
    enabled: boolean;
    channels: string[];
    sent: number;
    failed: number;
    dropped: number;
    pending: number;
  };
  enabled: boolean;
  sampledAt: number | null;
  lastErrorAt: number | null;
  persistence: string;
  active: Incident[];
  activeCount: number;
  history: Incident[];
};
export interface DiagnosticsSnapshot {
  alerts?: AlertsSnapshot;
  databaseDetails?: DatabaseDetails | null;
  infrastructure?: Infrastructure | null;
  simulationEnabled?: boolean;
  history: { at: number; ami: number | null; ari: number | null; db: number | null }[];
  amiLatencyMs: number | null;
  ari: {
    status: Status;
    websocketStatus: Status | "unknown";
    latencyMs: number | null;
    channels: number | null;
    bridges: number | null;
  };
  trunks: {
    registration?: { status: Status; rows: { name: string; endpoint: string; status: string }[] };
    status: Status;
    sampledAt?: string;
    rows: {
      endpoint: string;
      status: Status;
      monitor?: TrunkMonitor;
      contacts: { status: string; latencyMs: number | null }[];
    }[];
  };
  media: MediaPage;
  sampledAt: string;
  agent: { status: Status; uptimeSeconds: number };
  system: {
    hostname: string;
    cpuPercent: number | null;
    logicalCpus: number;
    memoryTotalBytes: number;
    memoryFreeBytes: number;
    uptimeSeconds: number;
    disk: { totalBytes: number; availableBytes: number } | null;
  };
  database: { status: Status; latencyMs: number | null };
  asterisk: {
    status: Status;
    activeCalls: number | null;
    startupDate: string | null;
    startupTime: string | null;
  };
}

export const getDiagnostics = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((data: { page: number; search: string; type: string; quality: string }) => ({
    page: Math.max(1, Math.floor(Number(data.page) || 1)),
    search: String(data.search || "").slice(0, 120),
    type: String(data.type || "all"),
    quality: String(data.quality || "all"),
  }))
  .handler(async ({ context, data }) => {
    if (context.role !== "admin") throw new Error("Forbidden: admin required");
    return authenticatedAgentFetch<DiagnosticsSnapshot>(
      context,
      "/admin/diagnostics?" +
        new URLSearchParams({
          page: String(data.page),
          search: data.search,
          type: data.type,
          quality: data.quality,
        }).toString(),
    );
  });

export const getDiagnosticSimulation = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator(
    (data: {
      page: number;
      search: string;
      type: string;
      quality: string;
      count: number;
      conferences: boolean;
      problems: boolean;
    }) => data,
  )
  .handler(async ({ context, data }) => {
    if (context.role !== "admin") throw new Error("Forbidden: admin required");
    const params = new URLSearchParams({
      simulation: "true",
      page: String(data.page),
      search: data.search,
      type: data.type,
      quality: data.quality,
      count: String(data.count),
      conferences: String(data.conferences),
      problems: String(data.problems),
    });
    return authenticatedAgentFetch<{
      media: MediaPage;
      history: DiagnosticsSnapshot["history"];
      simulated: true;
    }>(context, "/admin/diagnostics?" + params.toString());
  });

export const acknowledgeDiagnosticAlert = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((data: { id: number }) => {
    if (!Number.isSafeInteger(data.id) || data.id <= 0) throw Error("ID inválido");
    return data;
  })
  .handler(async ({ context, data }) => {
    if (context.role !== "admin") throw Error("Forbidden: admin required");
    return authenticatedAgentFetch<{ ok: boolean; persistence: string }>(
      context,
      "/admin/diagnostics/alerts/" + data.id + "/ack",
      { method: "POST" },
    );
  });

export const simulateDiagnosticAlerts = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    if (context.role !== "admin") throw Error("Forbidden");
    return authenticatedAgentFetch<{
      simulated: boolean;
      steps: Array<{ label: string; active: Incident[]; history: Incident[] }>;
    }>(context, "/admin/diagnostics/alert-simulation");
  });

export type MetricsExportFilters = {
  format: "csv" | "xlsx";
  group: "all" | "host" | "telephony" | "database";
  minutes: "5" | "10" | "15" | "30" | "60";
};

export const exportDiagnosticMetrics = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((data: MetricsExportFilters) => data)
  .handler(({ context, data }) => {
    if (context.role !== "admin") throw new Error("Acesso restrito a administradores.");
    const query = new URLSearchParams({
      format: data.format,
      group: data.group,
      minutes: data.minutes,
    });
    return authenticatedAgentFetch<{ filename: string; content: string; count: number }>(
      context,
      "/admin/diagnostics/metrics-export?" + query,
    );
  });
