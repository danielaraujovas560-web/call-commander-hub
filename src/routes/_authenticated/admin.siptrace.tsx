import { AccessDeniedError, AccessDeniedBoundary } from "@/components/access-denied";
import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import {
  getSipTraceConfig,
  listSipCalls,
  getSipCallPackets,
  type SipCallSummary,
} from "@/lib/siptrace.functions";
import { SipTraceViewer } from "@/components/sip-trace-viewer";
import { Badge } from "@/components/ui/badge";
import { Activity } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/siptrace")({
  head: () => ({ meta: [{ title: "SIP Trace — Painel PABX" }] }),
  errorComponent: AccessDeniedBoundary,
  beforeLoad: ({ context }) => {
    if (context.user?.role !== "admin") {
      throw new AccessDeniedError();
    }
  },
  component: AdminSipTracePage,
});

function AdminSipTracePage() {
  const fetchConfig = useServerFn(getSipTraceConfig);
  const fetchCalls = useServerFn(listSipCalls);
  const fetchPackets = useServerFn(getSipCallPackets);

  const [live, setLive] = useState(true);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedCall, setSelectedCall] = useState<SipCallSummary | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const cfg = useQuery({
    queryKey: ["siptrace-config"],
    queryFn: () => fetchConfig(),
  });

  const callsQuery = useQuery({
    queryKey: ["siptrace-calls", debouncedSearch],
    queryFn: () => fetchCalls({ data: { q: debouncedSearch } }),
    refetchInterval: live && !selectedCall ? 2000 : false,
  });

  const packetsQuery = useQuery({
    queryKey: ["siptrace-packets", selectedCall?.call_id],
    queryFn: () => fetchPackets({ data: { callId: selectedCall!.call_id } }),
    enabled: Boolean(selectedCall?.call_id),
    refetchInterval: live && Boolean(selectedCall) ? 2000 : false,
  });

  return (
    <div className="space-y-3 p-2 md:p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Activity className="h-5 w-5" />
            SIP Trace
          </h1>
          <p className="text-xs text-muted-foreground">
            Pesquise por número, ramal ou IP e abra o diagrama completo de sinalização SIP/SDP.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono text-xs">
            HEP UDP: {cfg.data?.hepPort ?? 9060}
          </Badge>
          <Badge variant="secondary" className="text-xs">
            {callsQuery.data?.length ?? 0} diálogos
          </Badge>
        </div>
      </div>

      <SipTraceViewer
        calls={callsQuery.data ?? []}
        selectedCall={selectedCall}
        onSelectCall={setSelectedCall}
        packets={packetsQuery.data ?? []}
        loadingCalls={callsQuery.isFetching}
        loadingPackets={packetsQuery.isFetching}
        live={live}
        onToggleLive={() => setLive((v) => !v)}
        onRefresh={() => {
          callsQuery.refetch();
          if (selectedCall) packetsQuery.refetch();
        }}
        search={search}
        onSearchChange={setSearch}
        serverIp={cfg.data?.serverIp}
      />
    </div>
  );
}
