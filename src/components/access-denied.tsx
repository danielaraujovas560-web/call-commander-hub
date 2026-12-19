import {
  ErrorComponent,
  Link,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export class AccessDeniedError extends Error {
  constructor(message = "Você não possui permissão para acessar esta página.") {
    super(message);
    this.name = "AccessDeniedError";
  }
}

export function AccessDenied({
  message = "Você não possui permissão para acessar esta página.",
}: {
  message?: string;
}) {
  const inCliente = useRouterState({
    select: ({ location }) =>
      location.pathname === "/cliente" || location.pathname.startsWith("/cliente/"),
  });

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <ShieldAlert className="h-12 w-12 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-4xl font-bold">403</h1>
      <h2 className="text-xl font-semibold">Acesso negado</h2>
      <p className="text-muted-foreground">{message}</p>
      <Button asChild>
        <Link to={inCliente ? "/cliente" : "/dashboard"}>
          {inCliente ? "Voltar à Visão Geral" : "Voltar ao dashboard"}
        </Link>
      </Button>
    </div>
  );
}

export function AccessDeniedBoundary(props: ErrorComponentProps) {
  if (props.error instanceof AccessDeniedError) {
    return <AccessDenied message={props.error.message} />;
  }
  return <ErrorComponent {...props} />;
}
