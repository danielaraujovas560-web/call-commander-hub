import { FieldHelp } from "@/components/field-help";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Clock, RefreshCw, Plus, Pencil, Trash2 } from "lucide-react";
import {
  listRegraHorario,
  createRegraHorario,
  updateRegraHorario,
  deleteRegraHorario,
  type RegraHorario,
  type AcaoHorario,
} from "@/lib/regra-horario.functions";
import { listUraDestinos } from "@/lib/uras.functions";
import { DestinoPicker } from "@/components/destino-picker";
import {
  emptyDestino,
  parseDestinoFromBackend,
  buildDestinoForBackend,
  isDestinoIncomplete,
  renderDestinoLabel,
  type DestinoValue,
  type DestinoTipo,
} from "@/lib/destinos";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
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
import { useClienteContext } from "@/context/cliente-context";

export const Route = createFileRoute("/_authenticated/cliente/regra-horario")({
  head: () => ({ meta: [{ title: "Horário de atendimento — Painel PABX" }] }),
  component: Page,
});

const DIAS = [
  { key: "mon", label: "Seg" },
  { key: "tue", label: "Ter" },
  { key: "wed", label: "Qua" },
  { key: "thu", label: "Qui" },
  { key: "fri", label: "Sex" },
  { key: "sat", label: "Sáb" },
  { key: "sun", label: "Dom" },
] as const;

const DIA_FULL: Record<string, string> = {
  mon: "Segunda",
  tue: "Terça",
  wed: "Quarta",
  thu: "Quinta",
  fri: "Sexta",
  sat: "Sábado",
  sun: "Domingo",
};
function formatDias(dias: string): string {
  return dias
    .split("&")
    .map((d) => DIA_FULL[d.trim().toLowerCase()] ?? d)
    .join(", ");
}

// Regra de horário aceita ações "terminais" (não outra HORARIO_ATENDIMENTO para
// evitar recursão) — mesmo conjunto do backend ENUM `acao_dentro/acao_fora`.
const ACOES_REGRA: { value: DestinoTipo; label: string }[] = [
  { value: "RAMAL", label: "Ramal" },
  { value: "FILA", label: "Fila" },
  { value: "URA", label: "URA" },
  { value: "EXTERNO", label: "Número Externo" },
  { value: "INTERNO", label: "Função Interna" },
  { value: "AUDIO", label: "Áudio" },
];

function Page() {
  const { tenantId, cliente } = useClienteContext();
  const qc = useQueryClient();
  const fn = useServerFn(listRegraHorario);
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["regra_horario", tenantId],
    queryFn: () => fn({ data: { tenant_id: tenantId } }),
    enabled: !!tenantId,
  });
  const regras = data?.regras ?? [];
  const [editing, setEditing] = useState<RegraHorario | null>(null);
  const delFn = useServerFn(deleteRegraHorario);
  const delMut = useMutation({
    mutationFn: (regra_identifier: string) =>
      delFn({ data: { regra_identifier, tenant_id: tenantId } }),
    onSuccess: () => {
      toast.success("Regra removida");
      qc.invalidateQueries({ queryKey: ["regra_horario", tenantId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const destinosFn = useServerFn(listUraDestinos);
  const { data: destinos } = useQuery({
    queryKey: ["ura-destinos", tenantId],
    queryFn: () => destinosFn({ data: { tenant_id: tenantId } }),
    enabled: !!tenantId,
  });

  if (!tenantId) return null;

  return (
    <div className="space-y-4 p-2 md:p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Clock className="h-6 w-6" /> Horário de Atendimento Personalizado
          </h1>
          <p className="text-sm text-muted-foreground">
            Regras de horário e destinos dentro/fora do expediente.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="icon" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          </Button>
          <RegraFormDialog tenantId={tenantId} destinos={destinos} />
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {(error as Error).message}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <Table>
          <TableHeader className="bg-muted/40">
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>Dias</TableHead>
              <TableHead>Horário</TableHead>
              <TableHead>Dentro</TableHead>
              <TableHead>Fora</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-10">
                  Carregando…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && regras.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-10 text-muted-foreground">
                  Nenhuma regra.
                </TableCell>
              </TableRow>
            )}
            {regras.map((r) => (
              <TableRow key={r.regra_identifier}>
                <TableCell className="font-medium">{r.nome}</TableCell>
                <TableCell className="text-xs">{formatDias(r.dias)}</TableCell>
                <TableCell className="font-mono text-xs">
                  {r.hora_inicial} → {r.hora_final}
                </TableCell>
                <TableCell>
                  <Badge variant="default" className="whitespace-nowrap">
                    {r.acao_dentro}
                  </Badge>{" "}
                  <span className="text-xs ml-1">
                    {renderDestinoLabel(destinos, r.acao_dentro, r.destino_dentro)}
                  </span>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary" className="whitespace-nowrap">
                    {r.acao_fora}
                  </Badge>{" "}
                  <span className="text-xs ml-1">
                    {renderDestinoLabel(destinos, r.acao_fora, r.destino_fora)}
                  </span>
                </TableCell>

                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="icon" onClick={() => setEditing(r)}>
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
                          <AlertDialogTitle>Remover regra "{r.nome}"?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Esta ação não pode ser desfeita.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction onClick={() => delMut.mutate(r.regra_identifier)}>
                            Remover
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {editing && (
        <RegraFormDialog
          key={editing.regra_identifier}
          tenantId={tenantId}
          destinos={destinos}
          regra={editing}
          open
          onOpenChange={(v) => !v && setEditing(null)}
        />
      )}
    </div>
  );
}

function parseDias(dias: string): string[] {
  return dias
    .split("&")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}
function trimTime(t: string): string {
  return (t || "").slice(0, 5);
}

function RegraFormDialog({
  tenantId,
  destinos,
  regra,
  open: co,
  onOpenChange,
}: {
  tenantId: number;
  destinos?: Awaited<ReturnType<typeof listUraDestinos>>;
  regra?: RegraHorario;
  open?: boolean;
  onOpenChange?: (v: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = co ?? internalOpen;
  const setOpen = (v: boolean) => (onOpenChange ? onOpenChange(v) : setInternalOpen(v));
  const editing = !!regra;

  const initialDentro = (): DestinoValue =>
    regra ? parseDestinoFromBackend(regra.acao_dentro, regra.destino_dentro) : { ...emptyDestino };
  const initialFora = (): DestinoValue =>
    regra
      ? parseDestinoFromBackend(regra.acao_fora, regra.destino_fora)
      : { ...emptyDestino, tipo: "INTERNO", destino: "desligar" };

  const [nome, setNome] = useState(regra?.nome ?? "");
  const [dias, setDias] = useState<string[]>(regra ? parseDias(regra.dias) : []);
  const [horaIni, setHoraIni] = useState(trimTime(regra?.hora_inicial ?? "08:00"));
  const [horaFim, setHoraFim] = useState(trimTime(regra?.hora_final ?? "18:00"));
  const [dentro, setDentro] = useState<DestinoValue>(initialDentro());
  const [fora, setFora] = useState<DestinoValue>(initialFora());

  useEffect(() => {
    if (open) {
      setNome(regra?.nome ?? "");
      setDias(regra ? parseDias(regra.dias) : []);
      setHoraIni(trimTime(regra?.hora_inicial ?? "08:00"));
      setHoraFim(trimTime(regra?.hora_final ?? "18:00"));
      setDentro(initialDentro());
      setFora(initialFora());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, regra]);

  const qc = useQueryClient();
  const createFn = useServerFn(createRegraHorario);
  const updateFn = useServerFn(updateRegraHorario);
  const mut = useMutation({
    mutationFn: () => {
      const body = {
        tenant_id: tenantId,
        nome,
        dias: dias.join("&"),
        hora_inicial: horaIni,
        hora_final: horaFim,
        acao_dentro: dentro.tipo as AcaoHorario,
        destino_dentro: buildDestinoForBackend(dentro),
        acao_fora: fora.tipo as AcaoHorario,
        destino_fora: buildDestinoForBackend(fora),
      };
      return editing
        ? updateFn({ data: { regra_identifier: regra!.regra_identifier, ...body } })
        : createFn({ data: body });
    },
    onSuccess: () => {
      toast.success(editing ? "Regra atualizada" : "Regra criada");
      qc.invalidateQueries({ queryKey: ["regra_horario", tenantId] });
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleDia = (d: string, checked: boolean) => {
    setDias((s) => (checked ? [...s, d] : s.filter((x) => x !== d)));
  };

  const canSubmit =
    !!nome && dias.length > 0 && !isDestinoIncomplete(dentro) && !isDestinoIncomplete(fora);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!editing && (
        <DialogTrigger asChild>
          <Button>
            <Plus className="mr-2 h-4 w-4" /> Nova regra
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Editar regra" : "Nova regra de horário"}</DialogTitle>
          <DialogDescription>Define destino dentro e fora do expediente.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mut.mutate();
          }}
          className="space-y-3"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <Label>Nome *</Label>{" "}
              <FieldHelp text="Nome usado para identificar este registro na página de regra-horario." />
            </div>
            <Input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
              maxLength={100}
            />
          </div>

          <div className="space-y-1">
            <Label>Dias *</Label>
            <div className="flex flex-wrap gap-3 pt-1">
              {DIAS.map((d) => (
                <label key={d.key} className="flex items-center gap-1.5 text-sm cursor-pointer">
                  <Checkbox
                    checked={dias.includes(d.key)}
                    onCheckedChange={(v) => toggleDia(d.key, !!v)}
                  />
                  <span>{d.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <Label>Hora inicial *</Label>{" "}
                <FieldHelp text="Horário aplicado a esta regra. Confira os dias e o período de funcionamento." />
              </div>
              <Input
                type="time"
                value={horaIni}
                onChange={(e) => setHoraIni(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <Label>Hora final *</Label>{" "}
                <FieldHelp text="Horário aplicado a esta regra. Confira os dias e o período de funcionamento." />
              </div>
              <Input
                type="time"
                value={horaFim}
                onChange={(e) => setHoraFim(e.target.value)}
                required
              />
            </div>
          </div>

          <fieldset className="rounded-md border p-3 space-y-2">
            <legend className="px-1 text-xs font-medium">Dentro do horário</legend>
            <DestinoPicker
              tenantId={tenantId}
              value={dentro}
              onChange={setDentro}
              allow={ACOES_REGRA}
              compact
            />
          </fieldset>

          <fieldset className="rounded-md border p-3 space-y-2">
            <legend className="px-1 text-xs font-medium">Fora do horário</legend>
            <DestinoPicker
              tenantId={tenantId}
              value={fora}
              onChange={setFora}
              allow={ACOES_REGRA}
              compact
            />
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={mut.isPending || !canSubmit}>
              {mut.isPending ? "Salvando…" : editing ? "Salvar" : "Criar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
