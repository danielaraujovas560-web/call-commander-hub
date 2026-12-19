export const statusOptions = [
  { value: "ANSWER", label: "Atendida" },
  { value: "NOANSWER", label: "Não Atendida" },
  { value: "BUSY", label: "Ocupado" },
  { value: "CANCEL", label: "Cancelada" },
  { value: "CHANUNAVAIL", label: "Canal Indisponível" },
  { value: "CONGESTION", label: "Congestionamento" },
  { value: "FAILED", label: "Falhou" },
  { value: "INVALIDARGS", label: "Argumento Inválido" },
  { value: "FORBIDDEN(PERM)", label: "Proibido (Sem permissão)" },
  { value: "FORBIDDEN(BLACK)", label: "Proibido (Blacklist)" },
  { value: "FORBIDDEN(TIME)", label: "Proibido (Regra Horário)" },
  { value: "FORBIDDEN(CHANNELEXC)", label: "Proibido (Simultanea excedida)" },
  { value: "FORBIDDEN(NOT_FOUND_DIAL)", label: "Proibido (Sem regra de discagem)" },
] as const;

export const tipoOptions = [
  { value: "ENTRADA", label: "Entrada" },
  { value: "SAIDA", label: "Saida" },
  { value: "INTERNO", label: "Interno" },
];

export const contextOptions = [
  { value: "INTERNO", label: "Interno" },
  { value: "EXTERNO", label: "Externo" },
];

export const tipoOptionsMapaDDD = [
  { value: "ENTRADA", label: "Entrada" },
  { value: "SAIDA", label: "Saida" },
];

export const eventOptions = [
  { value: "AGENTE_ATENDEU", label: "Atendida" },
  { value: "AGENTE_NAO_ATENDEU", label: "Não Atendida" },
  { value: "AGENTE_TIMEOUT", label: "Timeout Agente" },
  { value: "AGENTE_RECUSOU", label: "Recusada" },
  { value: "AGENTE_OCUPADO", label: "Ocupado" },
  { value: "TIMEOUT", label: "Timeout Fila" },
  { value: "CLIENTE_DESLIGOU", label: "Cliente Desligou" },
] as const;

export const reasonOptions = [
  { value: "OUTRO_ATENDEU", label: "Atendido por outro agente" },
  { value: "ATENDIDA_AGENTE", label: "Atendida pelo agente" },
  { value: "RECUSOU_CHAMADA", label: "Agente recusou a chamada na fila" },
  { value: "OCUPADO", label: "Agente Ocupado" },
  { value: "NINGUEM_ATENDEU_CLI", label: "Agente não atendeu" },
  { value: "NINGUEM_ATENDEU_FIL", label: "Agente não atendeu no tempo estabelecido" },
] as const;

export function getStatusLabel(status: string) {
  return statusOptions.find((s) => s.value === status)?.label ?? status;
}

export const getEventLabel = (value: string) =>
  eventOptions.find((o) => o.value === value)?.label ?? value;

export const getReasonLabel = (value: string) =>
  reasonOptions.find((o) => o.value === value)?.label ?? value;

export const notaColors: Record<number, string> = {
  1: "bg-[#EF4444] text-white hover:bg-[#EF4444]/90 border-transparent",
  2: "bg-[#F97316] text-white hover:bg-[#F97316]/90 border-transparent",
  3: "bg-[#EAB308] text-black hover:bg-[#EAB308]/90 border-transparent",
  4: "bg-[#84CC16] text-black hover:bg-[#84CC16]/90 border-transparent",
  5: "bg-[#22C55E] text-white hover:bg-[#22C55E]/90 border-transparent",
};
