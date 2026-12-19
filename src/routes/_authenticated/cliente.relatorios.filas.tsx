import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import { ListOrdered, Headset, ChevronLeft, ChevronRight } from "lucide-react";
import { listCdrFila } from "@/lib/relatorios.functions";
import { downloadGravacao } from "@/lib/ramais.functions";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ReportShell } from "@/components/report-shell";
import { ReportFilters, type ReportFilterValues } from "@/components/report-filters";
import { reasonOptions, getReasonLabel, eventOptions, getEventLabel } from "@/lib/report-labels";
import { useClienteContext } from "@/context/cliente-context";

function getTodayFilters(): ReportFilterValues {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const todayStr = `${year}-${month}-${day}`;

  return {
    from: `${todayStr}T00:00`,
    to: `${todayStr}T${hours}:${minutes}`,
  };
}

export const Route = createFileRoute("/_authenticated/cliente/relatorios/filas")({
  head: () => ({ meta: [{ title: "Relatório filas — Painel PABX" }] }),
  component: Page,
}); // clientes.$tenantId.relatorios.filas.tsx

function Page() {
  const { tenantId, cliente } = useClienteContext();
  const [fFila, setFFila] = useState<ReportFilterValues>(() => getTodayFilters());
  const [page, setPage] = useState(1);
  const fn = useServerFn(listCdrFila);
  const { data, isLoading, error } = useQuery({
    queryKey: ["cdr_fila", tenantId, page, fFila],
    queryFn: () => fn({ data: { tenant_id: tenantId, page, ...fFila } }),
    enabled: !!tenantId,
  });
  const rows = useMemo(() => data?.rows ?? [], [data]);

  const filaOptions = [
    ...new Map(
      rows.flatMap((r) =>
        r.display_name
          ? [[r.display_name, { value: r.display_name, label: r.display_name }] as const]
          : [],
      ),
    ).values(),
  ];

  const fnDownload = useServerFn(downloadGravacao);

  const executarDownload = async (linkedid: string) => {
    try {
      const response = await fnDownload({
        data: {
          linkedid,
          tipo: "fila",
          tenant_id: tenantId,
        },
      });

      let nomeArquivo = `call-${linkedid}.wav`;
      let blob: Blob;

      if (response instanceof Response) {
        blob = await response.blob();

        // Tenta extrair o nome do arquivo de dentro do "attachment; filename="nome_real.wav""
        const disposition = response.headers.get("content-disposition");
        if (disposition && disposition.includes("filename=")) {
          const match = disposition.match(/filename="?([^"]+)"?/);
          if (match && match[1]) {
            nomeArquivo = match[1];
          }
        }
      } else {
        throw new Error("Resposta de gravação inválida");
      }
      // Executa o download com o nome real dinâmico
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nomeArquivo;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
    } catch (err) {
      console.error("Erro ao baixar gravação:", err);
      alert("Não foi possível baixar o áudio.");
    }
  };

  return (
    <div className="space-y-4 p-2 md:p-3">
      <h1 className="text-xl font-bold flex items-center gap-2">
        <ListOrdered className="h-6 w-6" /> Relatório — Filas
      </h1>
      <ReportFilters
        storageKey="fFila"
        tenantId={tenantId}
        initialValues={fFila}
        defaultValues={getTodayFilters()}
        showExport={true}
        exportType="fila"
        exportFilters={fFila}
        onApply={(valores) => {
          setPage(1);
          setFFila(valores);
        }}
        fields={[
          { key: "linkedid", label: "Linked ID" },
          { key: "origem", label: "Agente" },
          { key: "fila", label: "Fila", options: filaOptions },
          { key: "status", label: "Evento", options: eventOptions },
          { key: "from", label: "De", type: "datetime-local" },
          { key: "to", label: "Até", type: "datetime-local" },
        ]}
      />
      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <ReportShell
          loading={isLoading}
          error={error as Error | null}
          empty={!isLoading && rows.length === 0}
        >
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead>Linked ID</TableHead>
                <TableHead>Fila</TableHead>
                <TableHead>Agente</TableHead>
                <TableHead>Evento</TableHead>
                <TableHead>Motivo</TableHead>
                <TableHead>Data/Hora</TableHead>
                <TableHead className="w-16 text-center pr-4">
                  <Headset className="mx-auto h-4 w-4 text-muted-foreground" />
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-mono text-xs">{r.linkedid}</TableCell>
                  <TableCell>{r.display_name}</TableCell>
                  <TableCell>{r.agente}</TableCell>
                  <TableCell>
                    <Badge
                      variant={r.evento === "AGENTE_ATENDEU" ? "default" : "secondary"}
                      className="whitespace-nowrap"
                    >
                      {getEventLabel(r.evento ?? "")}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">{getReasonLabel(r.motivo ?? "")}</TableCell>
                  <TableCell className="text-xs">{r.time_data}</TableCell>
                  <TableCell className="w-14 text-center pr-4">
                    {r.nome_gravacao && r.evento === "AGENTE_ATENDEU" ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 p-0"
                        onClick={() => executarDownload(r.linkedid)}
                        title="Baixar gravação"
                      >
                        <Headset className="h-4 w-4" />
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ReportShell>
        <div className="flex items-center justify-between border-t px-4 py-3 bg-muted/20">
          <span className="text-sm text-muted-foreground">
            Total de registros: <strong>{data?.total ?? rows.length}</strong>
          </span>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || isLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-4 w-4 mr-1" /> Anterior
            </Button>

            <span className="text-sm">
              Página <strong>{page}</strong> de <strong>{data?.totalPages ?? 1}</strong>
            </span>

            <Button
              variant="outline"
              size="sm"
              disabled={page >= (data?.totalPages ?? 1) || isLoading}
              onClick={() => setPage((p) => Math.min(data?.totalPages ?? 1, p + 1))}
            >
              Próxima <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
