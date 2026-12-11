import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth/require-auth";
import { authenticatedAgentFetch } from "./agent.server";

type Status = "online" | "unavailable";
type RtcpSample = { at: number; rttMs: number | null; reports: { ssrc: string; fractionLostRaw: number | null; jitterTimestampUnits: number | null; cumulativeLost: number | null }[] };
export interface DiagnosticsSnapshot {
  history: { at: number; ami: number | null; ari: number | null; db: number | null }[];
  amiLatencyMs: number | null;
  ari: { status: Status; websocketStatus: Status | "unknown"; latencyMs: number | null; channels: number | null; bridges: number | null };
  trunks: { status: Status; sampledAt?: string; rows: { endpoint: string; status: Status; contacts: { status: string; latencyMs: number | null }[] }[] };
  rtp: { id: string; linkedid: string; channel: string; rx: RtcpSample | null; tx: RtcpSample | null }[];
  sampledAt: string;
  agent: { status: Status; uptimeSeconds: number };
  system: { hostname: string; cpuPercent: number | null; logicalCpus: number; memoryTotalBytes: number; memoryFreeBytes: number; uptimeSeconds: number; disk: { totalBytes: number; availableBytes: number } | null };
  database: { status: Status; latencyMs: number | null };
  asterisk: { status: Status; activeCalls: number | null; startupDate: string | null; startupTime: string | null };
}

export const getDiagnostics = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    if (context.role !== "admin") throw new Error("Forbidden: admin required");
    return authenticatedAgentFetch<DiagnosticsSnapshot>(context, "/admin/diagnostics");
  });
