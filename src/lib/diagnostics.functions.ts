import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth/require-auth";
import { authenticatedAgentFetch } from "./agent.server";

type Status = "online" | "unavailable";
export interface DiagnosticsSnapshot {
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
