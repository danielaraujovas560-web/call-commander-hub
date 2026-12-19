import process from "node:process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { getRequest } from "@tanstack/react-start/server";

// Only enable the configured header when the ingress overwrites it and direct access is blocked.
function auditHeaders(secret: string, method: string, path: string): Record<string, string> {
  try {
    const req = getRequest();
    if (!req) return {};
    const configured = process.env.AUDIT_TRUSTED_IP_HEADER?.toLowerCase();
    const raw = configured ? req.headers.get(configured)?.trim() : undefined;
    const ip = raw && isIP(raw) ? raw : "";
    const agent = (req.headers.get("user-agent") || "")
      // eslint-disable-next-line no-control-regex -- Remove controles ASCII do cabeçalho antes de assinar.
      .replace(/[\x00-\x1f\x7f]/g, "")
      .slice(0, 512);
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", secret)
      .update(JSON.stringify([ts, method, path, ip, agent]))
      .digest("hex");
    return {
      "X-Audit-Timestamp": ts,
      "X-Audit-IP": ip,
      "X-Audit-Agent": agent,
      "X-Audit-Signature": sig,
    };
  } catch {
    return {};
  }
}

// HMAC-signed client for talking to the user's PABX mini-agent.
// Server-only — never import from client code.

export type AgentMethod = "GET" | "POST" | "DELETE" | "PUT";

function getConfig() {
  const url = process.env.PABX_AGENT_URL;
  const secret = process.env.PABX_AGENT_SECRET;
  if (!url || !secret) {
    throw new Error("PABX agent não configurado: defina PABX_AGENT_URL e PABX_AGENT_SECRET.");
  }
  const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  return { url: normalized.replace(/\/$/, ""), secret };
}

function signRequest(
  secret: string,
  method: string,
  path: string,
  body: string,
  headers: Record<string, string>,
) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(24).toString("hex");
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  const bodyHash = hash(body);
  const payload = JSON.stringify([
    "pabx-v2",
    timestamp,
    nonce,
    method.toUpperCase(),
    path,
    bodyHash,
    headers["X-Tenant-Id"] || "",
    hash(headers.Authorization || ""),
    headers["X-Audit-Signature"] || "",
  ]);
  headers["X-Timestamp"] = timestamp;
  headers["X-Request-Nonce"] = nonce;
  headers["X-Signature-V2"] = createHmac("sha256", secret).update(payload).digest("hex");
  // The panel can hot-reload before the previous process is restarted.
  headers["X-Signature"] = createHmac("sha256", secret)
    .update(`${timestamp}.${method.toUpperCase()}.${path}.${bodyHash}`)
    .digest("hex");
}

export async function agentFetch<T = unknown>(
  path: string,
  options: {
    method?: AgentMethod;
    body?: unknown;
    tenantId?: number;
    timeoutMs?: number;
    // Repassa o JWT do usuário (verificado localmente por requireAuth) para
    // rotas do pabx-agent que dependem de identidade: /tenant/resolve,
    // /admin/*, /clientes, /my/*, /audit-log. Essas rotas pulam a checagem
    // HMAC no pabx-agent e exigem Authorization: Bearer <token> em vez disso.
    bearerToken?: string;
  } = {},
): Promise<T> {
  const { url, secret } = getConfig();
  const method = options.method ?? "GET";
  const bodyStr = options.body == null ? "" : JSON.stringify(options.body);

  // path used for signing must include query string
  const fullPath = path.startsWith("/") ? path : `/${path}`;

  const headers: Record<string, string> = {
    ...auditHeaders(secret, method, fullPath),
    "Content-Type": "application/json",
  };
  if (options.tenantId != null) headers["X-Tenant-Id"] = String(options.tenantId);
  if (options.bearerToken) headers["Authorization"] = `Bearer ${options.bearerToken}`;

  const target = new URL(url + fullPath);
  signRequest(secret, method, target.pathname + target.search, bodyStr, headers);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);

  try {
    const res = await fetch(target, {
      redirect: "error",
      method,
      headers,
      body: bodyStr || undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Agente PABX retornou ${res.status}: ${text.slice(0, 300)}`);
    }
    return text ? (JSON.parse(text) as T) : (undefined as T);
  } finally {
    clearTimeout(timeout);
  }
}

export function isAgentConfigured() {
  return Boolean(process.env.PABX_AGENT_URL && process.env.PABX_AGENT_SECRET);
}

export async function authenticatedAgentFetch<T = unknown>(
  context: { token: string },
  path: string,
  options: Omit<Parameters<typeof agentFetch>[1], "bearerToken"> = {},
) {
  return agentFetch<T>(path, {
    ...options,
    bearerToken: context.token,
  });
}

export class AgentDownloadError extends Error {
  constructor(readonly status: number) {
    super(`Agente PABX retornou ${status}`);
  }
}

export async function agentDownload(
  path: string,
  options: {
    tenantId?: number;
    timeoutMs?: number;
    bearerToken?: string;
  } = {},
): Promise<Response> {
  const { url, secret } = getConfig();

  const method = "GET";
  const bodyStr = "";

  const fullPath = path.startsWith("/") ? path : `/${path}`;

  const headers: Record<string, string> = {
    ...auditHeaders(secret, method, fullPath),
  };

  if (options.tenantId != null) {
    headers["X-Tenant-Id"] = String(options.tenantId);
  }

  if (options.bearerToken) {
    headers["Authorization"] = `Bearer ${options.bearerToken}`;
  }

  const target = new URL(url + fullPath);
  signRequest(secret, method, target.pathname + target.search, bodyStr, headers);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 30000); // 30s timeout para downloads maiores

  try {
    const res = await fetch(target, {
      redirect: "error",
      method,
      headers,
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new AgentDownloadError(res.status);
    }

    return res;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Wrapper autenticado para download de arquivos/gravações do agente PABX.
 */
export async function authenticatedAgentDownload(
  context: { token: string },
  path: string,
  options: Omit<Parameters<typeof agentDownload>[1], "bearerToken"> = {},
): Promise<Response> {
  return agentDownload(path, {
    ...options,
    bearerToken: context.token,
  });
}
