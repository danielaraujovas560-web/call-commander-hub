import type { listUraDestinos } from "@/lib/uras.functions";

export type DestinoTipo =
  "RAMAL" | "FILA" | "URA" | "EXTERNO" | "INTERNO" | "AUDIO" | "REGRA_HORARIO";

export type DestinoValue = {
  tipo: DestinoTipo | "";
  destino: string;
  externoNumero: string;
  externoTronco: string;
};

export const emptyDestino: DestinoValue = {
  tipo: "",
  destino: "",
  externoNumero: "",
  externoTronco: "",
};

export function parseDestinoFromBackend(tipo: string, destino: string): DestinoValue {
  const t = String(tipo || "").toUpperCase() as DestinoTipo;
  if (t === "EXTERNO" && destino.includes("/")) {
    const [n, tr] = destino.split("/");
    return { tipo: t, destino: "", externoNumero: n, externoTronco: tr };
  }
  return { tipo: t, destino, externoNumero: "", externoTronco: "" };
}

export function buildDestinoForBackend(v: DestinoValue): string {
  if (v.tipo === "EXTERNO") return `${v.externoNumero}/${v.externoTronco}`;
  return v.destino;
}

export function isDestinoIncomplete(v: DestinoValue): boolean {
  if (!v.tipo) return true;
  if (v.tipo === "EXTERNO") return !v.externoNumero || !v.externoTronco;
  return !v.destino;
}

/** Render label of a saved (tipo, destino) tuple using the same lookup lists. */
export function renderDestinoLabel(
  destinosData: Awaited<ReturnType<typeof listUraDestinos>> | undefined,
  tipo?: string,
  destino?: string,
): string {
  if (!tipo || !destino) return "-";

  const t = tipo.toUpperCase();

  switch (t) {
    case "RAMAL": {
      const item = destinosData?.ramais?.find((r) => String(r.value) === String(destino));
      // Exibe: "João Silva (1001)" ou apenas o label
      return item ? `${item.label} (${item.ramal})` : destino;
    }

    case "FILA": {
      const item = destinosData?.filas?.find((f) => String(f.value) === String(destino));
      return item ? item.label : destino;
    }

    case "URA": {
      const item = destinosData?.uras?.find((u) => String(u.value) === String(destino));
      return item ? item.label : destino;
    }

    case "REGRA_HORARIO":
    case "REGRA": {
      const item = destinosData?.regras?.find((reg) => String(reg.value) === String(destino));
      return item ? item.label : destino;
    }

    case "TRONCO": {
      const item = destinosData?.troncos?.find((tr) => String(tr.value) === String(destino));
      return item ? item.label : destino;
    }

    case "AUDIO": {
      const item = destinosData?.audios?.find((a) => String(a.value) === String(destino));
      return item ? item.label : destino;
    }

    case "INTERNO": {
      if (destino === "desligar") return "Desligar";
      if (destino === "repetir") return "Repetir";
      return destino;
    }

    case "EXTERNO": {
      const [numero, troncoPjsip] = destino.split("/");
      const tronco = destinosData?.troncos?.find((tr) => String(tr.value) === String(troncoPjsip));
      const troncoNome = tronco?.label || troncoPjsip;

      return `Número Externo: ${numero} / ${troncoNome}`;
    }

    default:
      return destino;
  }
}
