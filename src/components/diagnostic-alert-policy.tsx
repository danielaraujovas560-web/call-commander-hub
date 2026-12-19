import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  getAlertPolicy,
  updateAlertPolicy,
  type AlertLimits,
  type AlertPolicyResponse,
} from "@/lib/diagnostic-alert-policy.functions";

const limitLabels = {
  warning: "Aviso",
  critical: "Crítico",
  margin: "Margem de recuperação",
} as const;

export function DiagnosticAlertPolicy() {
  const read = useServerFn(getAlertPolicy);
  const query = useQuery({
    queryKey: ["diagnostic-alert-policy"],
    queryFn: () => read(),
    retry: false,
  });
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="text-base">Limites de alertas</CardTitle>
      </CardHeader>
      <CardContent>
        {query.isPending && <p className="text-sm text-muted-foreground">Carregando limites…</p>}
        {query.isError && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-destructive">
              Não foi possível carregar os limites.
            </p>
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          </div>
        )}
        {query.data && <PolicyForm settings={query.data} />}
      </CardContent>
    </Card>
  );
}

function PolicyForm({ settings }: { settings: AlertPolicyResponse }) {
  const [draft, setDraft] = useState(settings.policy);
  const [saved, setSaved] = useState(settings.policy);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const write = useServerFn(updateAlertPolicy);
  const queryClient = useQueryClient();
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  function setLimit(metric: string, field: keyof AlertLimits, value: number) {
    setDraft((previous) => ({
      ...previous,
      thresholds: {
        ...previous.thresholds,
        [metric]: { ...previous.thresholds[metric], [field]: value },
      },
    }));
  }
  async function save() {
    setPending(true);
    setMessage("");
    setError("");
    try {
      for (const [metric, limits] of Object.entries(draft.thresholds)) {
        if (!(
          limits.warning < limits.critical &&
          limits.margin < limits.warning &&
          limits.margin <= limits.critical - limits.warning
        )) {
          setError(`Confira os limites e a margem de ${settings.metrics[metric].label}.`);
          return;
        }
      }
      const result = await write({ data: draft });
      queryClient.setQueryData(["diagnostic-alert-policy"], result);
      setSaved(result.policy);
      setDraft(result.policy);
      setMessage("Limites salvos. A próxima coleta aplica a nova política.");
    } catch {
      setError("Não foi possível salvar os limites de alertas.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="text-sm text-muted-foreground">
        A confirmação exige amostras consecutivas. A margem indica quanto o valor precisa cair
        abaixo do limite para iniciar a recuperação.
      </p>
      <fieldset disabled={pending} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ["confirmSamples", "Amostras para confirmar"],
              ["recoverySamples", "Amostras para recuperar"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="space-y-1 text-sm font-medium">
              <span>{label}</span>
              <Input
                required
                type="number"
                min={1}
                max={20}
                step={1}
                value={Number.isFinite(draft[key]) ? draft[key] : ""}
                onChange={(event) => {
                  const value = event.currentTarget.valueAsNumber;
                  setDraft((previous) => ({ ...previous, [key]: value }));
                }}
              />
            </label>
          ))}
        </div>
        <div className="divide-y rounded-md border">
          {Object.entries(settings.metrics).map(([key, metric]) => (
            <div key={key} className="grid gap-3 p-3 sm:grid-cols-4 sm:items-center">
              <p className="text-sm font-medium">
                {metric.label} ({metric.unit})
              </p>
              {(Object.keys(limitLabels) as (keyof AlertLimits)[]).map((field) => {
                const value = draft.thresholds[key][field];
                return (
                  <label key={field} className="space-y-1 text-xs text-muted-foreground">
                    <span>{limitLabels[field]}</span>
                    <Input
                      required
                      aria-label={`${metric.label} · ${limitLabels[field]}`}
                      type="number"
                      min={0}
                      max={metric.max}
                      step="any"
                      value={Number.isFinite(value) ? value : ""}
                      onChange={(event) => setLimit(key, field, event.currentTarget.valueAsNumber)}
                    />
                  </label>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" type="button" onClick={() => setDraft(settings.defaults)}>
            Restaurar padrão
          </Button>
          <Button type="submit" disabled={!dirty || pending}>
            {pending ? "Salvando…" : "Salvar limites"}
          </Button>
        </div>
      </fieldset>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
