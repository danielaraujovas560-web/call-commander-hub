import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "./require-auth";

export const whoAmI = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { authenticatedAgentFetch } = await import("../agent.server");
    const me = await authenticatedAgentFetch<{ role: "admin" | "cliente" }>(context, "/auth/me");
    return { userId: context.userId, role: me.role };
  });
