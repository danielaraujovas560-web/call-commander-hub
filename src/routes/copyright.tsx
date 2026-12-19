import { createFileRoute, Link } from "@tanstack/react-router";
import { Copyright } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

export const Route = createFileRoute("/copyright")({
  head: () => ({
    meta: [{ title: "Direitos autorais — Painel PABX" }],
  }),
  component: CopyrightPage,
});

function CopyrightPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Copyright className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-semibold">Direitos autorais</h1>
          <p className="text-sm text-muted-foreground">PABX Virtual</p>
        </CardHeader>
        <CardContent className="space-y-6 text-center">
          <div className="space-y-2">
            <p className="font-medium">© {new Date().getFullYear()} Daniel Araujo</p>
            <p className="text-sm text-muted-foreground">Todos os direitos reservados.</p>
          </div>
          <p className="text-sm text-muted-foreground">
            Call Commander Hub — painel de gestão e monitoramento do PABX Virtual.
          </p>
          <Button asChild>
            <Link to="/auth">Acessar o painel</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
