import { toast } from "sonner";
import { AccessDeniedError, AccessDeniedBoundary } from "@/components/access-denied";
import { FieldHelp } from "@/components/field-help";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { Ban, Plus, Search, Trash2, ShieldBan } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  ManagementDialogContent as DialogContent,
  ManagementDialogHeader as DialogHeader,
  ManagementDialogFooter as DialogFooter,
} from "@/components/ui/management-dialog";

import { createFirewall, deleteFirewall, listFirewall } from "@/lib/firewall.functions";

export const Route = createFileRoute("/_authenticated/admin/blacklist")({
  head: () => ({ meta: [{ title: "BlackList — Painel PABX" }] }),
  errorComponent: AccessDeniedBoundary,
  beforeLoad: ({ context }) => {
    if (context.user?.role !== "admin") {
      throw new AccessDeniedError();
    }
  },
  loader: async () => {
    return await listFirewall();
  },
  component: BlacklistPage,
});

const date = new Date();
const dateNow = date.toLocaleDateString("sv-SE");

function BlacklistPage() {
  const { firewall } = Route.useLoaderData();
  const router = useRouter();

  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [ip, setIp] = useState("");
  const [motivo, setMotivo] = useState("");
  const [loading, setLoading] = useState(false);

  const blacklist = useMemo(() => {
    return firewall.filter((item) => item.tipo === "BLACKLIST");
  }, [firewall]);

  const filteredBlacklist = useMemo(() => {
    const value = search.toLowerCase().trim();

    if (!value) {
      return blacklist;
    }

    return blacklist.filter(
      (item) =>
        item.ip.toLowerCase().includes(value) ||
        item.motivo?.toLowerCase().includes(value) ||
        item.origem.toLowerCase().includes(value),
    );
  }, [blacklist, search]);

  async function handleCreate() {
    if (!ip.trim()) return;

    try {
      setLoading(true);

      const result = await createFirewall({
        data: {
          ip: ip.trim(),
          tipo: "BLACKLIST",
          motivo: motivo.trim() || undefined,
        },
      });

      if (result.applicationPending)
        toast.warning("IP cadastrado. Bloqueio no servidor não confirmado.");
      setIp("");
      setMotivo("");
      setOpen(false);

      await router.invalidate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao cadastrar IP.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(id: number, ip: string, tipo: "BLACKLIST") {
    try {
      const result = await deleteFirewall({
        data: { id, ip, tipo },
      });
      if (result.applicationPending)
        toast.warning("Registro removido. Liberação no servidor não confirmada.");

      await router.invalidate();
    } catch (error) {
      toast.error("Falha ao remover IP.");
      console.error("Erro ao remover IP da blacklist:", error);
    }
  }

  return (
    <div className="space-y-4 p-2 md:p-3">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted/40">
            <ShieldBan className="h-5 w-5" />
          </div>

          <div>
            <h1 className="text-xl font-semibold tracking-tight">Blacklist</h1>

            <p className="text-sm text-muted-foreground">
              Gerencie os endereços IP bloqueados pelo firewall.
            </p>
          </div>
        </div>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              Adicionar IP
            </Button>
          </DialogTrigger>

          <DialogContent>
            <DialogHeader>
              <DialogTitle>Adicionar IP à blacklist</DialogTitle>

              <DialogDescription>
                O endereço será bloqueado pelo firewall do servidor.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="ip">Endereço IP</Label>{" "}
                  <FieldHelp text="Defina o valor de Endereço IP para este registro." />
                </div>

                <Input
                  id="ip"
                  placeholder="Ex.: 192.168.1.100"
                  value={ip}
                  onChange={(event) => setIp(event.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="motivo">
                  Motivo <span className="text-muted-foreground">(opcional)</span>
                </Label>

                <Input
                  id="motivo"
                  placeholder="Ex.: IP malicioso"
                  value={motivo}
                  onChange={(event) => setMotivo(event.target.value)}
                />
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={loading}>
                Cancelar
              </Button>

              <Button variant="destructive" onClick={handleCreate} disabled={!ip.trim() || loading}>
                <Ban className="mr-2 h-4 w-4" />
                {loading ? "Bloqueando..." : "Bloquear IP"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Resumo */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="shadow-sm">
          <CardHeader className="pb-2 space-y-1.5 p-4">
            <CardDescription>IPs bloqueados</CardDescription>

            <CardTitle className="text-2xl">{blacklist.length}</CardTitle>
          </CardHeader>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="pb-2 space-y-1.5 p-4">
            <CardDescription>Bloqueios automáticos</CardDescription>

            <CardTitle className="text-2xl">
              {blacklist.filter((item) => item.origem === "AUTO").length}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="pb-2 space-y-1.5 p-4">
            <CardDescription>Bloqueios diários</CardDescription>

            <CardTitle className="text-2xl">
              {blacklist.filter((item) => item.created_at.split(" ")[0] === `${dateNow}`).length}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Lista */}
      <Card className="shadow-sm">
        <CardHeader className="space-y-1.5 p-4">
          <CardTitle>Endereços bloqueados</CardTitle>

          <CardDescription>IPs registrados atualmente na blacklist global.</CardDescription>
        </CardHeader>

        <CardContent className="p-4">
          <div className="mb-4 flex items-center">
            <div className="relative w-full max-w-sm">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />

              <Input
                placeholder="Pesquisar IP ou motivo..."
                className="pl-9"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>

          {filteredBlacklist.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-12 text-center">
              <Ban className="mb-3 h-8 w-8 text-muted-foreground" />

              <p className="font-medium">{search ? "Nenhum IP encontrado" : "Blacklist vazia"}</p>

              <p className="mt-1 text-sm text-muted-foreground">
                {search
                  ? "Nenhum endereço corresponde à pesquisa."
                  : "Nenhum endereço IP está bloqueado no momento."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40">
                  <tr>
                    <th className="h-11 px-4 text-left font-medium">Endereço IP</th>

                    <th className="h-11 px-4 text-left font-medium">Motivo</th>

                    <th className="h-11 px-4 text-left font-medium">Origem</th>

                    <th className="h-11 px-4 text-left font-medium">Status</th>

                    <th className="h-11 px-4 text-left font-medium">Adicionado em</th>

                    <th className="h-11 px-4 text-right font-medium">Ações</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredBlacklist.map((item) => (
                    <tr key={item.id} className="border-b last:border-0">
                      <td className="px-4 py-3">
                        <span className="font-mono font-medium">{item.ip}</span>
                      </td>

                      <td className="px-4 py-3 text-muted-foreground">{item.motivo || "—"}</td>

                      <td className="px-4 py-3">
                        <Badge
                          variant={item.origem === "AUTO" ? "secondary" : "outline"}
                          className="whitespace-nowrap"
                        >
                          {item.origem === "AUTO" ? "Automático" : "Manual"}
                        </Badge>
                      </td>

                      <td className="px-4 py-3">
                        <Badge variant="destructive" className="whitespace-nowrap">
                          Bloqueado
                        </Badge>
                      </td>

                      <td className="px-4 py-3 text-muted-foreground">
                        {new Date(item.created_at).toLocaleString("pt-BR")}
                      </td>

                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Remover da blacklist"
                          disabled={item.tipo !== "BLACKLIST"}
                          onClick={() => {
                            if (item.tipo === "BLACKLIST") {
                              handleDelete(item.id, item.ip, item.tipo);
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
