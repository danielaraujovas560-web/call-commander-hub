import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth/require-auth";
import { authenticatedAgentFetch } from "@/lib/agent.server";

export type AlertLimits = { warning: number; critical: number; margin: number };
export type AlertPolicy = {
  confirmSamples: number;
  recoverySamples: number;
  thresholds: Record<string, AlertLimits>;
};
export type AlertPolicyResponse = {
  policy: AlertPolicy;
  defaults: AlertPolicy;
  metrics: Record<string, { label: string; unit: string; max: number }>;
};
const path = "/admin/diagnostics/alert-policy";

export const getAlertPolicy = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(({ context }) => authenticatedAgentFetch<AlertPolicyResponse>(context, path));

export const updateAlertPolicy = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((data: AlertPolicy) => data)
  .handler(({ context, data }) =>
    authenticatedAgentFetch<AlertPolicyResponse>(context, path, { method: "PUT", body: data }),
  );
