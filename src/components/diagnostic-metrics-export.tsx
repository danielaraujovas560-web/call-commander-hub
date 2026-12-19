import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { exportDiagnosticMetrics, type MetricsExportFilters } from "@/lib/diagnostics.functions";

export function DiagnosticMetricsExport() {
  const [group, setGroup] = useState<MetricsExportFilters["group"]>("all");
  const [minutes, setMinutes] = useState<MetricsExportFilters["minutes"]>("15");
  const [format, setFormat] = useState<MetricsExportFilters["format"]>("csv");
  const download = useServerFn(exportDiagnosticMetrics);

  const mutation = useMutation({
    mutationFn: async (filters: MetricsExportFilters) => {
      const file = await download({ data: filters });
      const bytes = Uint8Array.from(atob(file.content), (char) => char.charCodeAt(0));
      const type =
        filters.format === "csv"
          ? "text/csv;charset=utf-8"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      const url = URL.createObjectURL(new Blob([bytes], { type }));
      const link = document.createElement("a");
      link.href = url;
      link.download = file.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return file.count;
    },
    onSuccess: (count) => {
      if (count === 0) toast.info("Arquivo gerado sem amostras no período.");
      else toast.success(`${count} ${count === 1 ? "amostra exportada" : "amostras exportadas"}.`);
    },
    onError: () => toast.error("Não foi possível exportar as métricas."),
  });

  const selectClass = "h-9 w-full rounded-md border bg-background px-2 text-sm";
  return (
    <Card>
      <CardHeader className="p-4">
        <CardTitle className="text-base">Exportar métricas</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0">
        <p className="text-sm text-muted-foreground">
          O arquivo contém as amostras coletadas desde a inicialização do agente, com horário UTC.
        </p>
        <fieldset
          disabled={mutation.isPending}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
        >
          <label className="space-y-1 text-sm">
            <span>Grupo</span>
            <select
              className={selectClass}
              value={group}
              onChange={(event) => setGroup(event.currentTarget.value as typeof group)}
            >
              <option value="all">Todos</option>
              <option value="host">Infraestrutura</option>
              <option value="telephony">Telefonia e RTP</option>
              <option value="database">MariaDB</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span>Período</span>
            <select
              className={selectClass}
              value={minutes}
              onChange={(event) => setMinutes(event.currentTarget.value as typeof minutes)}
            >
              <option value="5">Últimos 5 minutos</option>
              <option value="10">Últimos 10 minutos</option>
              <option value="15">Últimos 15 minutos</option>
              <option value="30">Últimos 30 minutos</option>
              <option value="60">Última hora</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span>Formato</span>
            <select
              className={selectClass}
              value={format}
              onChange={(event) => setFormat(event.currentTarget.value as typeof format)}
            >
              <option value="csv">CSV</option>
              <option value="xlsx">Excel</option>
            </select>
          </label>
          <Button
            type="button"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate({ group, minutes, format })}
          >
            <Download className="mr-2 h-4 w-4" aria-hidden="true" />
            {mutation.isPending ? "Exportando…" : "Baixar"}
          </Button>
        </fieldset>
      </CardContent>
    </Card>
  );
}
