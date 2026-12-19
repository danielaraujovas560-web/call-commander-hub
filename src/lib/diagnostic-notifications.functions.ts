import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth/require-auth";
import { authenticatedAgentFetch } from "@/lib/agent.server";
export type NotificationSettings = {
  monitorEnabled: boolean;
  notificationsEnabled: boolean;
  minSeverity: "warning" | "critical";
  events: { opened: boolean; severity: boolean; resolved: boolean };
  webhook: {
    enabled: boolean;
    url: string;
    method: "POST" | "PUT";
    template: string;
    headersConfigured: boolean;
  };
  telegram: { enabled: boolean; chats: string; tokenConfigured: boolean };
  baileys: { enabled: boolean; phones: string };
  baileysStatus?: { status: string; qrBase64: string | null; number: string | null };
};
export type NotificationUpdate = {
  monitorEnabled?: boolean;
  notificationsEnabled?: boolean;
  minSeverity?: "warning" | "critical";
  events?: NotificationSettings["events"];
  webhook?: {
    enabled?: boolean;
    url?: string;
    method?: "POST" | "PUT";
    template?: string;
    headers?: Record<string, string> | null;
  };
  telegram?: { enabled?: boolean; chats?: string; token?: string; clearToken?: boolean };
  baileys?: { enabled?: boolean; phones?: string };
};
export type Inbox = {
  unread: number;
  items: {
    id: string;
    createdAt: number;
    read: boolean;
    type: string;
    incident: { label: string; severity: "warning" | "critical"; value: number };
  }[];
  deliveries: {
    channel: string;
    state: string;
    attempts: number;
    next_at: number;
    last_error: string | null;
  }[];
};
const admin = (role: string) => {
  if (role !== "admin") throw Error("Acesso restrito a administradores.");
};
export const getDiagnosticNotificationSettings = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    admin(context.role);
    return authenticatedAgentFetch<NotificationSettings>(
      context,
      "/admin/diagnostics/notification-settings",
    );
  });
export const saveDiagnosticNotificationSettings = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((data: NotificationUpdate) => data)
  .handler(async ({ context, data }) => {
    admin(context.role);
    return authenticatedAgentFetch<NotificationSettings & { applicationPending?: boolean }>(
      context,
      "/admin/diagnostics/notification-settings",
      { method: "PUT", body: data },
    );
  });
export const getDiagnosticInbox = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    admin(context.role);
    return authenticatedAgentFetch<Inbox>(context, "/admin/diagnostics/notifications");
  });
export const markDiagnosticNotificationRead = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ context, data }) => {
    admin(context.role);
    return authenticatedAgentFetch<{ ok: boolean }>(
      context,
      "/admin/diagnostics/notifications/" + encodeURIComponent(data.id) + "/read",
      { method: "POST" },
    );
  });
export const testDiagnosticNotification = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((data: { channel: "webhook" | "telegram" | "baileys" }) => data)
  .handler(async ({ context, data }) => {
    admin(context.role);
    return authenticatedAgentFetch<{ ok: boolean; count: number }>(
      context,
      "/admin/diagnostics/notifications/test",
      { method: "POST", body: data },
    );
  });
export const connectDiagnosticBaileys = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    admin(context.role);
    return authenticatedAgentFetch<NonNullable<NotificationSettings["baileysStatus"]>>(
      context,
      "/admin/diagnostics/notification-baileys/connect",
      { method: "POST" },
    );
  });
export const disconnectDiagnosticBaileys = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    admin(context.role);
    return authenticatedAgentFetch<{ status: string; qrBase64: null; number: null }>(
      context,
      "/admin/diagnostics/notification-baileys/disconnect",
      { method: "POST" },
    );
  });
