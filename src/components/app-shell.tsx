import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  PhoneCall,
  Building2,
  Server,
  Activity,
  LogOut,
  LayoutDashboard,
  ShieldCheck,
  ShieldBan,
  Users,
  ArrowLeft,
  Workflow,
  MessagesSquare,
  GitBranch,
  ListOrdered,
  Music,
  BarChart3,
  PhoneIncoming,
  Router as RouterIcon,
  Hash,
  Cable,
  Star,
  MapPin,
  Clock,
  ClipboardCheck,
  ClipboardList,
  UsersRound,
  Settings,
  Brain,
  Plug,
  type LucideIcon,
} from "lucide-react";

import { setStoredToken } from "@/lib/auth/attach-auth";
import { logoutAudit } from "@/lib/auth/login.functions";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useIsAdmin } from "@/hooks/use-role";
import { getClienteByTenant } from "@/lib/clientes.functions";
import { getActiveTenantCookie } from "@/lib/tenant.session"; // Importado para ler o cookie ativo
import { getConfiguracoes } from "@/lib/configuracoes.functions";
import { enterprise } from "@/config";
import { AdminNotificationBell } from "@/components/admin-notification-bell";

interface NavItem {
  to: string;
  label: string;
  icon: typeof Users;
  adminOnly?: boolean;
  params?: Record<string, string>;
  exact?: boolean;
}

const mainNav: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/clientes", label: "Clientes", icon: Building2 },
];

const adminNav: NavItem[] = [
  { to: "/admin/blacklist", label: "Blacklist", icon: ShieldBan },
  { to: "/admin/whitelist", label: "Whitelist", icon: ShieldCheck },
  { to: "/admin/usuarios", label: "Usuários", icon: UsersRound },
  { to: "/admin/siptrace", label: "SIP Trace", icon: Activity },
  { to: "/admin/diagnosticos", label: "Diagnóstico", icon: Activity },
  { to: "/admin/auditoria", label: "Auditoria", icon: ClipboardList },
  { to: "/admin/configuracoes", label: "Configurações", icon: Settings },
  { to: "/admin/servidor", label: "Servidor", icon: Server },
];

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { isAdmin } = useIsAdmin();

  // Se o caminho começar com /cliente, exibe a Sidebar do Cliente
  const isClienteRoute = pathname === "/cliente" || pathname.startsWith("/cliente/");

  const recordLogout = useServerFn(logoutAudit);
  async function handleLogout() {
    try {
      await Promise.race([recordLogout(), new Promise((resolve) => setTimeout(resolve, 2500))]);
    } catch {
      // Uma falha de auditoria não deve impedir o encerramento da sessão local.
    }
    await queryClient.cancelQueries();
    queryClient.clear();
    setStoredToken(null);
    Object.keys(localStorage).forEach((key) => {
      if (/_[0-9]+$/.test(key)) {
        localStorage.removeItem(key);
      }
    });
    router.navigate({ to: "/auth", replace: true });
  }

  return (
    <TooltipProvider delayDuration={150}>
      <div className="flex h-screen overflow-hidden bg-muted/20">
        {isClienteRoute ? (
          <ClienteSidebar pathname={pathname} isAdmin={isAdmin} onLogout={handleLogout} />
        ) : (
          <MainSidebar pathname={pathname} isAdmin={isAdmin} onLogout={handleLogout} />
        )}

        <main className="flex min-w-0 flex-1 flex-col h-full overflow-hidden">
          <div className="min-h-0 flex-1 overflow-auto">
            <div className="mx-auto max-w-[96rem] p-6">{children}</div>
          </div>
        </main>
      </div>
    </TooltipProvider>
  );
}

// ---------- main sidebar ----------
const sidebarHeaderClass = "flex h-[53px] shrink-0 items-center border-b px-4";

function MainSidebar({
  pathname,
  isAdmin,
  onLogout,
}: {
  pathname: string;
  isAdmin: boolean;
  onLogout: () => void;
}) {
  const visibleNav = mainNav.filter((item) => !item.adminOnly || isAdmin);

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r bg-card">
      <div className={cn(sidebarHeaderClass, "gap-2")}>
        <div className="flex h-8 w-8 items-center justify-center rounded bg-primary text-primary-foreground">
          <PhoneCall className="h-4 w-4" />
        </div>
        <span className="font-semibold">{enterprise.name}</span>
      </div>

      <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
        {visibleNav.map((item) => (
          <NavLink key={item.to} item={item} pathname={pathname} />
        ))}

        {isAdmin && (
          <div className="pt-4">
            <p className="px-3 pb-1 text-xs uppercase tracking-wide text-muted-foreground">
              Administração
            </p>
            {adminNav.map((item) => (
              <NavLink key={item.to} item={item} pathname={pathname} />
            ))}
          </div>
        )}
      </nav>

      <div className="shrink-0 space-y-1 border-t p-3">
        {isAdmin && <AdminNotificationBell key={pathname} />}
        <Button variant="ghost" className="w-full justify-start" onClick={onLogout}>
          <LogOut className="mr-2 h-4 w-4" />
          Sair
        </Button>
      </div>
    </aside>
  );
}

// ---------- cliente-scoped sidebar ----------
function ClienteSidebar({
  pathname,
  isAdmin,
  onLogout,
}: {
  pathname: string;
  isAdmin: boolean;
  onLogout: () => void;
}) {
  const fnGetCliente = useServerFn(getClienteByTenant);
  const fnGetConfiguracoes = useServerFn(getConfiguracoes);

  const { data, isLoading } = useQuery({
    queryKey: ["cliente-ativo"],
    queryFn: () => fnGetCliente(), // Não precisa passar nada no data!
    retry: false,
  });

  const { data: configuracoes } = useQuery({
    queryKey: ["config-geral", "app-shell"],
    queryFn: () =>
      fnGetConfiguracoes({
        data: {
          chaves: ["modulos.ia", "modulos.pesquisa_satisfacao"],
        },
      }),
  });

  const cliente = data?.cliente;
  const tenantId = cliente?.tenant_id;

  const pesquisaEnabled =
    configuracoes?.some(
      (config) => config.chave === "modulos.pesquisa_satisfacao" && config.valor === "true",
    ) ?? false;

  const iaEnabled =
    configuracoes?.some((config) => config.chave === "modulos.ia" && config.valor === "true") ??
    false;

  // Rotas atualizadas para a estrutura /cliente/... sem param de URL
  const config = [
    { to: "/cliente", label: "Visão geral", icon: LayoutDashboard, exact: true },
    { to: "/cliente/ramais", label: "Ramais", icon: PhoneCall, exact: false },
    { to: "/cliente/filas", label: "Filas", icon: ListOrdered, exact: false },
    { to: "/cliente/uras", label: "URAs", icon: Workflow, exact: false },
    { to: "/cliente/conferencias", label: "Conferências", icon: MessagesSquare, exact: false },
    { to: "/cliente/audios", label: "Áudios", icon: Music, exact: false },
    { to: "/cliente/blacklist", label: "Blacklist", icon: ShieldBan, exact: false },
    { to: "/cliente/regra-horario", label: "Horário Atendimento", icon: Clock, exact: false },
    { to: "/cliente/horario-ramais", label: "Horário Ramais", icon: Users, exact: false },
    {
      to: "/cliente/pesquisa-satisfacao",
      label: "Pesquisa Satisfação",
      icon: Star,
      exact: false,
      enabled: pesquisaEnabled,
    },
    { to: "/cliente/roteamento", label: "Roteamento", icon: RouterIcon, exact: false },
    { to: "/cliente/troncos", label: "Troncos", icon: Cable, exact: false },
    { to: "/cliente/regras", label: "Regras", icon: GitBranch, exact: false },
    { to: "/cliente/ia", label: "IA", icon: Brain, enabled: iaEnabled },
    { to: "/cliente/integracoes", label: "Integrações", icon: Plug },
  ] as const;

  const relatorios = [
    { to: "/cliente/relatorios/geral", label: "Geral", icon: PhoneCall },
    { to: "/cliente/relatorios/filas", label: "Filas", icon: ListOrdered },
    { to: "/cliente/relatorios/uras", label: "URAs", icon: Workflow },
    { to: "/cliente/relatorios/ddd", label: "Por DDD", icon: MapPin },
    {
      to: "/cliente/relatorios/pesquisa",
      label: "Pesq. satisfação",
      icon: Star,
      enabled: pesquisaEnabled,
    },
  ] as const;

  const renderItem = (item: { to: string; label: string; icon: LucideIcon; exact?: boolean }) => {
    const Icon = item.icon;
    const active = item.exact
      ? pathname === item.to
      : pathname === item.to || pathname.startsWith(item.to + "/");

    return (
      <Link
        key={item.to}
        to={item.to}
        className={cn(
          "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
          active
            ? "bg-primary text-primary-foreground"
            : "text-foreground/70 hover:bg-accent hover:text-foreground",
        )}
      >
        <Icon className="h-4 w-4" />
        {item.label}
      </Link>
    );
  };

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r bg-card">
      <div className={sidebarHeaderClass}>
        <Link
          to="/clientes"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3 w-3" /> Voltar para Clientes
        </Link>
      </div>

      <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
        <p className="px-3 pb-1 pt-1 text-xs uppercase tracking-wide text-muted-foreground">
          Configuração
        </p>
        {config.filter((item) => !("enabled" in item) || item.enabled !== false).map(renderItem)}

        <div className="pt-4">
          <p className="px-3 pb-1 text-xs uppercase tracking-wide text-muted-foreground">
            Relatórios
          </p>
          {relatorios
            .filter((item) => !("enabled" in item) || item.enabled !== false)
            .map(renderItem)}
        </div>
      </nav>

      <div className="shrink-0 space-y-1 border-t p-3">
        {isAdmin && <AdminNotificationBell key={pathname} />}
        <Button variant="ghost" className="w-full justify-start" onClick={onLogout}>
          <LogOut className="mr-2 h-4 w-4" />
          Sair
        </Button>
      </div>
    </aside>
  );
}

function NavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon;
  const active = item.exact
    ? pathname === item.to
    : pathname === item.to || pathname.startsWith(item.to + "/");
  const className = cn(
    "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
    active
      ? "bg-primary text-primary-foreground"
      : "text-foreground/70 hover:bg-accent hover:text-foreground",
  );

  return (
    <Link to={item.to} className={className}>
      <Icon className="h-4 w-4" />
      {item.label}
    </Link>
  );
}
