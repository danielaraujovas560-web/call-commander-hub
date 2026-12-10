import os from "node:os";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/require-auth";
import { authenticatedAgentFetch } from "./agent.server";

export interface SipPacket {
  id?: number;
  call_id: string;
  linkedid?: string | null;
  ts_usec: string;
  src_ip: string;
  src_port: number;
  dst_ip: string;
  dst_port: number;
  method: string;
  raw_sip: string;
}

export interface SipCallSummary {
  call_id: string;
  inicio_usec: string;
  fim_usec: string;
  pacotes: number;
  pernas?: number;
  metodo_inicial: string;
  ultimo_status: string;
  origem: string;
  destino: string;
  caller?: string;
  callee?: string;
}

function detectLocalServerIp(): string {
  const nets = os.networkInterfaces();
  for (const iface of Object.values(nets)) {
    for (const addr of iface || []) {
      if (addr.family === "IPv4" && !addr.internal && addr.address !== "127.0.0.1") {
        return addr.address;
      }
    }
  }
  return "127.0.0.1";
}

export const getSipTraceConfig = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    if (context.role !== "admin") throw new Error("Forbidden: admin required");
    const cfg = await authenticatedAgentFetch<{ hepPort: number; serverIp?: string }>(
      context,
      "/siptrace/config",
    );
    return {
      ...cfg,
      serverIp: cfg.serverIp || detectLocalServerIp(),
    };
  });

export const listSipCalls = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((d: unknown) =>
    z
      .object({
        q: z.string().optional(),
      })
      .optional()
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    if (context.role !== "admin") throw new Error("Forbidden: admin required");
    const query = data?.q?.trim() || "";
    const res = await authenticatedAgentFetch<{ calls: SipCallSummary[] }>(
      context,
      "/siptrace/calls",
      {
        method: "POST",
        body: { q: query },
      },
    );
    return res.calls ?? [];
  });

export const getSipCallPackets = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator((d: unknown) => z.object({ callId: z.string().min(1) }).parse(d))
  .handler(async ({ data, context }) => {
    if (context.role !== "admin") throw new Error("Forbidden: admin required");
    const res = await authenticatedAgentFetch<{ packets: SipPacket[] }>(
      context,
      `/siptrace/calls/${encodeURIComponent(data.callId)}`,
    );
    return res.packets ?? [];
  });
