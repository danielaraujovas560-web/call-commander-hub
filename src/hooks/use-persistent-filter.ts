import { useState, useEffect } from "react";
import type { ReportFilterValues } from "@/components/report-filters";

// ==========================================
// 1. HOOK CENTRALIZADO PARA O PAI USAR
// ==========================================
export function usePersistentFilter(
  key: string,
  tenantId: string | number | undefined,
  getDefaultValues: () => ReportFilterValues,
) {
  const [filtro, setFiltro] = useState<ReportFilterValues>(() => {
    if (typeof window !== "undefined" && tenantId) {
      const saved = localStorage.getItem(`${key}_${tenantId}`);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {
          // Dados inválidos no armazenamento local usam os filtros padrão.
        }
      }
    }
    return getDefaultValues();
  });

  useEffect(() => {
    if (!tenantId) return;

    if (typeof window !== "undefined") {
      const saved = localStorage.getItem(`${key}_${tenantId}`);
      if (saved) {
        try {
          setFiltro(JSON.parse(saved));
          return;
        } catch {
          // Dados inválidos no armazenamento local usam os filtros padrão.
        }
      }
    }
    setFiltro(getDefaultValues());
  }, [tenantId, key, getDefaultValues]);

  return [filtro, setFiltro] as const;
}
