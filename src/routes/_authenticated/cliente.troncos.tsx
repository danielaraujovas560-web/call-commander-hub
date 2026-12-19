import { FieldHelp } from "@/components/field-help";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { Cable, RefreshCw, Plus, Pencil, Trash2, Lock, HelpCircle } from "lucide-react";
import {
  listTroncos,
  listTroncosStatus,
  createTronco,
  updateTronco,
  deleteTronco,
  type Tronco,
} from "@/lib/troncos.functions";
import { OnlineBadge } from "@/components/online-badge";
import { useIsAdmin } from "@/hooks/use-role";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Dialog, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  ManagementDialogContent as DialogContent,
  ManagementDialogHeader as DialogHeader,
  ManagementDialogFooter as DialogFooter,
} from "@/components/ui/management-dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useClienteContext } from "@/context/cliente-context";

export const Route = createFileRoute("/_authenticated/cliente/troncos")({
  head: () => ({ meta: [{ title: "Troncos — Cliente — Painel PABX" }] }),
  component: TroncosPage,
});

function TroncosPage() {
  const { isAdmin } = useIsAdmin();
  const { tenantId, cliente, isLoading, error } = useClienteContext();
  const qc = useQueryClient();

  // 1. Busca de Troncos (Ajustado com tenantId, queryKey e enabled)
  const fn = useServerFn(listTroncos);
  const {
    data,
    refetch,
    isFetching,
    isLoading: isLoadingTroncos,
  } = useQuery({
    queryKey: ["troncos", tenantId],
    queryFn: () => fn({ data: { tenant_id: tenantId } }),
    enabled: !!tenantId,
  });

  const troncos = data?.troncos ?? [];

  // 2. Status dos Troncos (Adicionado o enabled)
  const statusFn = useServerFn(listTroncosStatus);
  const { data: statusData } = useQuery({
    queryKey: ["troncos-status", tenantId],
    queryFn: () => statusFn({ data: { tenant_id: tenantId } }),
    refetchInterval: 10_000,
    enabled: !!tenantId,
  });

  const [editing, setEditing] = useState<Tronco | null>(null);

  // 3. Mutation de Delete (Invalida a mesma chave corretamente)
  const delFn = useServerFn(deleteTronco);
  const delMut = useMutation({
    mutationFn: (tronco_pjsip: string) => delFn({ data: { tronco_pjsip, tenant_id: tenantId } }),
    onSuccess: () => {
      toast.success("Tronco removido");
      qc.invalidateQueries({ queryKey: ["troncos", tenantId] });
      qc.invalidateQueries({ queryKey: ["troncos-status", tenantId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4 p-2 md:p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Cable className="h-6 w-6" /> Troncos
          </h1>
          <p className="text-sm text-muted-foreground">
            {isAdmin ? (
              "Configuração de troncos SIP."
            ) : (
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3 w-3" /> Somente leitura (admin edita).
              </span>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="icon" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          </Button>
          {isAdmin && tenantId && <TroncoFormDialog tenantId={tenantId} />}
        </div>
      </div>

      {!!error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error instanceof Error ? error.message : String(error)}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <Table>
          <TableHeader className="bg-muted/40">
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>IP</TableHead>
              <TableHead>Porta</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Prefixo</TableHead>
              <TableHead>Registrar</TableHead>
              <TableHead>Status</TableHead>
              {isAdmin && <TableHead className="text-right">Ações</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-10">
                  Carregando…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && troncos.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-10 text-muted-foreground">
                  Nenhum tronco.
                </TableCell>
              </TableRow>
            )}
            {troncos.map((t) => (
              <TableRow key={t.tronco_pjsip}>
                <TableCell className="font-medium">{t.nome}</TableCell>
                <TableCell className="font-mono text-xs">{t.ip ?? "-"}</TableCell>
                <TableCell className="font-mono">{t.porta ?? "-"}</TableCell>
                <TableCell>
                  <Badge variant="outline" className="whitespace-nowrap">
                    {t.tipo}
                  </Badge>
                </TableCell>
                <TableCell className="font-mono">{t.techprefix ?? "-"}</TableCell>
                <TableCell>{t.registrar === "sim" ? "Sim" : "Não"}</TableCell>
                <TableCell>
                  <OnlineBadge state={statusData?.endpoints?.[t.tronco_pjsip]} showLabel />
                </TableCell>
                {isAdmin && (
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" onClick={() => setEditing(t)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Remover tronco {t.nome}?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Remove endpoint, aor, auth, id_ips e registrations.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction onClick={() => delMut.mutate(t.tronco_pjsip)}>
                              Remover
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {editing && isAdmin && tenantId && (
        <TroncoFormDialog
          tenantId={tenantId}
          tronco={editing}
          open
          onOpenChange={(v) => !v && setEditing(null)}
        />
      )}
    </div>
  );
}

function TroncoFormDialog({
  tenantId,
  tronco,
  open: controlledOpen,
  onOpenChange,
}: {
  tenantId: number;
  tronco?: Tronco;
  open?: boolean;
  onOpenChange?: (v: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (v: boolean) => (onOpenChange ? onOpenChange(v) : setInternalOpen(v));
  const editing = !!tronco;

  const [form, setForm] = useState({
    nome: tronco?.nome ?? "",
    ip: tronco?.ip ?? "",
    porta: tronco?.porta ?? "5060",
    tipo: tronco?.tipo ?? "STFC",
    techprefix: tronco?.techprefix ?? "",
    registrar: (tronco?.registrar === "sim") as boolean,
    login: tronco?.login ?? "",
    senha: tronco?.senha ?? "",
    roteamento_simplificado: tronco?.roteamento_simplificado === 1,
  });

  useEffect(() => {
    if (open && tronco) {
      setForm({
        nome: tronco.nome ?? "",
        ip: tronco.ip ?? "",
        porta: tronco.porta ?? "5060",
        tipo: tronco.tipo ?? "STFC",
        techprefix: tronco.techprefix ?? "",
        registrar: tronco.registrar === "sim",
        login: tronco.login ?? "",
        senha: tronco.senha ?? "",
        roteamento_simplificado: tronco.roteamento_simplificado === 1,
      });
    } else if (open && !tronco) {
      setForm({
        nome: "",
        ip: "",
        porta: "5060",
        tipo: "STFC",
        techprefix: "",
        registrar: false,
        login: "",
        senha: "",
        roteamento_simplificado: true,
      });
    }
  }, [open, tronco]);

  const qc = useQueryClient();
  const createFn = useServerFn(createTronco);
  const updateFn = useServerFn(updateTronco);
  const mut = useMutation({
    mutationFn: () => {
      const tipo = form.tipo;
      if (tipo !== "STFC" && tipo !== "E164") throw new Error("Selecione um tipo de tronco válido");
      const body = {
        tenant_id: tenantId,
        nome: form.nome,
        ip: form.ip,
        porta: form.porta || "5060",
        tipo,
        techprefix: form.techprefix || "",
        registrar: (form.registrar ? "sim" : "não") as "sim" | "não",
        login: form.registrar ? form.login : "",
        senha: form.registrar ? form.senha : "",
        roteamento_simplificado: form.roteamento_simplificado ? 1 : 0,
      };
      return editing
        ? updateFn({ data: { tronco_pjsip: tronco!.tronco_pjsip, ...body } })
        : createFn({ data: body });
    },
    onSuccess: () => {
      toast.success(editing ? "Tronco atualizado" : "Tronco criado");
      qc.invalidateQueries({ queryKey: ["troncos", tenantId] });
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!editing && (
        <DialogTrigger asChild>
          <Button>
            <Plus className="mr-2 h-4 w-4" /> Novo tronco
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Editar tronco ${tronco!.nome}` : "Novo tronco"}</DialogTitle>
          <DialogDescription>Configuração dos endpoints, aors e registros PJSIP.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mut.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <Label>Nome *</Label>{" "}
                <FieldHelp text="Nome usado para identificar este registro na página de troncos." />
              </div>
              <Input
                value={form.nome}
                onChange={(e) => setForm({ ...form, nome: e.target.value })}
                required
                maxLength={50}
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <Label>Tipo</Label> <FieldHelp text="Defina o valor de Tipo para este registro." />
              </div>
              <Select
                value={form.tipo}
                onValueChange={(v) => {
                  if (v === "STFC" || v === "E164") setForm({ ...form, tipo: v });
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="STFC">STFC</SelectItem>
                  <SelectItem value="E164">E164</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2 space-y-1">
              <div className="flex items-center gap-1.5">
                <Label>IP / DNS *</Label>{" "}
                <FieldHelp text="Defina o valor de IP / DNS para este registro." />
              </div>
              <Input
                value={form.ip}
                onChange={(e) => setForm({ ...form, ip: e.target.value })}
                required
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <Label>Porta</Label>{" "}
                <FieldHelp text="Defina o valor de Porta para este registro." />
              </div>
              <Input
                value={form.porta}
                onChange={(e) => setForm({ ...form, porta: e.target.value })}
                placeholder="5060"
              />
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <Label>Techprefix (só números)</Label>{" "}
              <FieldHelp text="Número utilizado nesta configuração. Confira o formato antes de salvar." />
            </div>
            <Input
              value={form.techprefix}
              onChange={(e) => setForm({ ...form, techprefix: e.target.value.replace(/\D/g, "") })}
              maxLength={20}
            />
          </div>
          <div className="flex items-center gap-1.5">
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={form.roteamento_simplificado}
                onCheckedChange={(v) => setForm({ ...form, roteamento_simplificado: v })}
              />
              Roteamento Simplificado
            </label>
            <FieldHelp text="Deixe ativo para utilizar as regras do sistema, ao desmarcar, será necessário configurar regras novas em 'Regras'." />
          </div>
          <div className="flex items-center gap-1.5">
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={form.registrar}
                onCheckedChange={(v) => setForm({ ...form, registrar: v })}
              />
              Registrar
            </label>
            <FieldHelp text="Necessário Login e Senha para enviar um Register a operadora." />
          </div>
          {form.registrar && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <Label>Login</Label>{" "}
                  <FieldHelp text="Defina o valor de Login para este registro." />
                </div>
                <Input
                  value={form.login}
                  onChange={(e) => setForm({ ...form, login: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <Label>Senha</Label>{" "}
                  <FieldHelp text="Credencial de autenticação. Guarde em local seguro e evite reutilizá-la." />
                </div>
                <Input
                  value={form.senha}
                  onChange={(e) => setForm({ ...form, senha: e.target.value })}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={mut.isPending || !form.nome || !form.ip}>
              {mut.isPending ? "Salvando…" : editing ? "Salvar" : "Criar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
