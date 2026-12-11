import {useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Bell,CheckCheck} from "lucide-react";
import {Button} from "@/components/ui/button";
import {getDiagnosticInbox,markDiagnosticNotificationRead} from "@/lib/diagnostic-notifications.functions";
export function AdminNotificationBell(){
 const [open,setOpen]=useState(false),qc=useQueryClient(),load=useServerFn(getDiagnosticInbox),read=useServerFn(markDiagnosticNotificationRead);
 const query=useQuery({queryKey:["admin-diagnostic-inbox"],queryFn:()=>load(),refetchInterval:15000,retry:false});
 const date=(at:number)=>new Date(at).toLocaleString("pt-BR");
 return <div className="relative z-20 flex h-16 shrink-0 items-center justify-end border-b bg-card px-5">
  <Button variant="ghost" size="sm" onClick={()=>setOpen(v=>!v)} aria-label="Notificações administrativas"><Bell className="mr-2 h-4 w-4"/>Notificações {query.data&&query.data.unread>0?<span className="ml-2 rounded-full bg-destructive px-2 text-xs text-destructive-foreground">{query.data.unread}</span>:null}</Button>
  {open&&<div className="absolute right-4 top-full z-50 mt-1 max-h-[70vh] w-[min(92vw,26rem)] overflow-auto rounded-lg border bg-popover p-3 shadow-lg">
    <div className="flex items-center justify-between"><strong>Incidentes recentes</strong><Button variant="ghost" size="sm" onClick={()=>setOpen(false)}>Fechar</Button></div>
    {query.isError&&<p className="text-sm text-destructive">Notificações indisponíveis.</p>}
    {!query.data?.items.length&&<p className="py-3 text-sm text-muted-foreground">Nenhuma notificação registrada.</p>}
    {query.data?.items.map(item=><div className="space-y-1 border-b py-3 text-sm" key={item.id}>
     <div className="flex items-center gap-2"><strong>{item.incident.label}</strong>{!item.read&&<span className="h-2 w-2 rounded-full bg-primary"/>}</div>
     <p>{item.type==="opened"?"Incidente aberto":item.type==="severity"?"Gravidade alterada":"Incidente recuperado"} · {item.incident.severity==="critical"?"Crítico":"Atenção"}</p>
     <p className="text-xs text-muted-foreground">{date(item.createdAt)}</p>
     {!item.read&&<Button variant="outline" size="sm" onClick={async()=>{try{await read({data:{id:item.id}});await qc.invalidateQueries({queryKey:["admin-diagnostic-inbox"]});}catch{}}}><CheckCheck className="mr-1 h-3 w-3"/>Marcar como lida</Button>}
    </div>)}
    <a href="/admin/diagnosticos" className="block pt-2 text-sm underline" onClick={()=>setOpen(false)}>Abrir Central de Diagnóstico</a>
  </div>}
 </div>;
}
