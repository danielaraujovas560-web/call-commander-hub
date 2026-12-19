import { AccessDenied, AccessDeniedError, AccessDeniedBoundary } from "@/components/access-denied";
import { FieldHelp } from "@/components/field-help";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import {
  listUsers,
  createUser,
  updateUser,
  deleteUser,
  setRole,
  addTenantLink,
  removeTenantLink,
  listTenants,
} from "@/lib/admin.functions";
import { useIsAdmin } from "@/hooks/use-role";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  ManagementDialogContent as DialogContent,
  ManagementDialogHeader as DialogHeader,
  ManagementDialogFooter as DialogFooter,
} from "@/components/ui/management-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Trash2, Plus, Pencil, UserPlus, ShieldCheck, Users } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/usuarios")({
  head: () => ({ meta: [{ title: "Administração — Usuários" }] }),
  errorComponent: AccessDeniedBoundary,
  beforeLoad: ({ context }) => {
    if (context.user?.role !== "admin") throw new AccessDeniedError();
  },
  component: Page,
});

type AdminUser = {
  id: string;
  email: string | undefined;
  nome: string | null;
  role: "admin" | "cliente";
  tenants: { tenant_id: number; label: string | null; is_default: boolean }[];
};

function Page() {
  const { isAdmin, isLoading } = useIsAdmin();
  if (isLoading) return <p>Carregando…</p>;
  if (!isAdmin) return <AccessDenied />;
  return <UsersAdmin />;
}

function UsersAdmin() {
  const fetchUsers = useServerFn(listUsers);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => fetchUsers({}),
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["admin-users"] });
  const users: AdminUser[] = data?.users ?? [];
  const clientes = users.filter((u) => u.role === "cliente");
  const admins = users.filter((u) => u.role === "admin");

  return (
    <div className="space-y-4 p-2 md:p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Administração</h1>
          <p className="text-muted-foreground">
            Gerencie usuários clientes e administradores do painel.
          </p>
        </div>
        <NewUserDialog onDone={invalidate} />
      </div>

      {isLoading ? (
        <p>Carregando…</p>
      ) : (
        <Tabs defaultValue="clientes" className="w-full">
          <TabsList className="rounded-lg">
            <TabsTrigger value="clientes" className="gap-2">
              <Users className="h-4 w-4" />
              Usuários ({clientes.length})
            </TabsTrigger>
            <TabsTrigger value="admins" className="gap-2">
              <ShieldCheck className="h-4 w-4" />
              Administradores ({admins.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="clientes">
            <UsersTable users={clientes} showTenants onChange={invalidate} />
          </TabsContent>
          <TabsContent value="admins">
            <UsersTable users={admins} showTenants={false} onChange={invalidate} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function UsersTable({
  users,
  showTenants,
  onChange,
}: {
  users: AdminUser[];
  showTenants: boolean;
  onChange: () => void;
}) {
  if (users.length === 0) {
    return (
      <div className="rounded-md border bg-card p-6 text-sm text-muted-foreground">
        Nenhum usuário neste grupo.
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <Table>
        <TableHeader className="bg-muted/40">
          <TableRow>
            <TableHead>Email</TableHead>
            <TableHead>Nome</TableHead>
            <TableHead>Perfil</TableHead>
            {showTenants && <TableHead>Clientes / Tenants</TableHead>}
            <TableHead className="text-right">Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((u) => (
            <UserRow key={u.id} user={u} showTenants={showTenants} onChange={onChange} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function UserRow({
  user,
  showTenants,
  onChange,
}: {
  user: AdminUser;
  showTenants: boolean;
  onChange: () => void;
}) {
  const setRoleFn = useServerFn(setRole);
  const deleteFn = useServerFn(deleteUser);

  const roleMut = useMutation({
    mutationFn: (role: "admin" | "cliente") => setRoleFn({ data: { user_id: user.id, role } }),
    onSuccess: () => {
      toast.success("Perfil atualizado");
      onChange();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: () => deleteFn({ data: { user_id: user.id } }),
    onSuccess: () => {
      toast.success("Usuário removido");
      onChange();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <TableRow>
      <TableCell className="font-mono text-xs">{user.email}</TableCell>
      <TableCell>{user.nome ?? "—"}</TableCell>
      <TableCell>
        <Select value={user.role} onValueChange={(v) => roleMut.mutate(v as "admin" | "cliente")}>
          <SelectTrigger className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="admin">
              <span className="flex items-center gap-1">
                <ShieldCheck className="h-3 w-3" /> admin
              </span>
            </SelectItem>
            <SelectItem value="cliente">
              <span className="flex items-center gap-1">
                <Users className="h-3 w-3" /> cliente
              </span>
            </SelectItem>
          </SelectContent>
        </Select>
      </TableCell>
      {showTenants && (
        <TableCell>
          <TenantCell userId={user.id} tenants={user.tenants} onChange={onChange} />
        </TableCell>
      )}
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <EditUserDialog user={user} onDone={onChange} />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              if (confirm(`Remover ${user.email}?`)) delMut.mutate();
            }}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

function EditUserDialog({ user, onDone }: { user: AdminUser; onDone: () => void }) {
  const fn = useServerFn(updateUser);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    nome: user.nome ?? "",
    email: user.email ?? "",
    password: "",
    role: user.role,
  });

  const mut = useMutation({
    mutationFn: () => {
      const patch: {
        user_id: string;
        nome?: string;
        email?: string;
        password?: string;
        role?: AdminUser["role"];
      } = { user_id: user.id };
      if (form.nome && form.nome !== user.nome) patch.nome = form.nome;
      if (form.email && form.email !== user.email) patch.email = form.email;
      if (form.password) patch.password = form.password;
      if (form.role !== user.role) patch.role = form.role;
      return fn({ data: patch });
    },
    onSuccess: () => {
      toast.success("Usuário atualizado");
      setForm({ ...form, password: "" });
      setOpen(false);
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setForm({
            nome: user.nome ?? "",
            email: user.email ?? "",
            password: "",
            role: user.role,
          });
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon">
          <Pencil className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar usuário</DialogTitle>
          <DialogDescription>
            Altere nome, email, senha ou perfil. Deixe a senha em branco para mantê-la.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <Label>Nome</Label>{" "}
              <FieldHelp text="Nome usado para identificar este registro na página de usuarios." />
            </div>
            <Input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <Label>Email</Label> <FieldHelp text="Defina o valor de Email para este registro." />
            </div>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <Label>Nova senha (opcional)</Label>{" "}
              <FieldHelp text="Credencial de autenticação. Guarde em local seguro e evite reutilizá-la." />
            </div>
            <Input
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="mín. 8 caracteres"
            />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <Label>Perfil</Label>{" "}
              <FieldHelp text="Defina o valor de Perfil para este registro." />
            </div>
            <Select
              value={form.role}
              onValueChange={(v) => setForm({ ...form, role: v as "admin" | "cliente" })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cliente">cliente</SelectItem>
                <SelectItem value="admin">admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button disabled={mut.isPending} onClick={() => mut.mutate()}>
            Salvar alterações
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TenantCell({
  userId,
  tenants,
  onChange,
}: {
  userId: string;
  tenants: { tenant_id: number; label: string | null; is_default: boolean }[];
  onChange: () => void;
}) {
  const addFn = useServerFn(addTenantLink);
  const removeFn = useServerFn(removeTenantLink);
  const [open, setOpen] = useState(false);
  const [tenantId, setTenantId] = useState("");
  const [label, setLabel] = useState("");
  const [isDefault, setIsDefault] = useState(false);

  const fetchTenants = useServerFn(listTenants);

  const { data: tenantsData, isLoading: tenantsLoading } = useQuery({
    queryKey: ["admin-tenants"],
    queryFn: () => fetchTenants({}),
  });

  const availableTenants = (tenantsData?.tenants ?? []).filter(
    (tenant) =>
      !tenants.some((linkedTenant) => linkedTenant.tenant_id === Number(tenant.tenant_id)),
  );

  const addMut = useMutation({
    mutationFn: () =>
      addFn({
        data: {
          user_id: userId,
          tenant_id: Number(tenantId),
          label: label || undefined,
          is_default: isDefault,
        },
      }),
    onSuccess: () => {
      toast.success("Tenant vinculado");
      setTenantId("");
      setLabel("");
      setIsDefault(false);
      setOpen(false);
      onChange();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeMut = useMutation({
    mutationFn: (tid: number) => removeFn({ data: { user_id: userId, tenant_id: tid } }),
    onSuccess: () => {
      toast.success("Vínculo removido");
      onChange();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="flex flex-wrap items-center gap-1">
      {tenants.length === 0 && <span className="text-xs text-muted-foreground">—</span>}
      {tenants.map((t) => (
        <Badge
          key={t.tenant_id}
          variant={t.is_default ? "default" : "secondary"}
          className="gap-1 whitespace-nowrap"
        >
          {t.label ? `${t.label} (#${t.tenant_id})` : `#${t.tenant_id}`}
          <button
            type="button"
            className="ml-1 opacity-70 hover:opacity-100"
            onClick={() => removeMut.mutate(t.tenant_id)}
          >
            ×
          </button>
        </Badge>
      ))}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button size="sm" variant="ghost" className="h-6 px-2">
            <Plus className="h-3 w-3" />
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Vincular usuário a um cliente</DialogTitle>
            <DialogDescription>
              Associa este usuário a um cliente existente no PABX.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <div className="flex items-center gap-1.5">
                <Label>Cliente</Label>{" "}
                <FieldHelp text="Defina o valor de Cliente para este registro." />
              </div>
              <Select
                value={tenantId}
                onValueChange={(value) => {
                  setTenantId(value);
                  const tenant = availableTenants.find((t) => String(t.tenant_id) === value);

                  setLabel(tenant?.razao_social ?? "");
                }}
                disabled={tenantsLoading}
              >
                <SelectTrigger>
                  <SelectValue
                    placeholder={tenantsLoading ? "Carregando clientes..." : "Selecione um cliente"}
                  />
                </SelectTrigger>

                <SelectContent>
                  {availableTenants.map((tenant) => (
                    <SelectItem key={tenant.tenant_id} value={String(tenant.tenant_id)}>
                      {tenant.razao_social ?? `Tenant #${tenant.tenant_id}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button disabled={!tenantId || addMut.isPending} onClick={() => addMut.mutate()}>
              Vincular
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NewUserDialog({ onDone }: { onDone: () => void }) {
  const fn = useServerFn(createUser);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    email: "",
    password: "",
    nome: "",
    role: "cliente" as "admin" | "cliente",
  });

  const mut = useMutation({
    mutationFn: () =>
      fn({
        data: {
          email: form.email,
          password: form.password,
          nome: form.nome,
          role: form.role,
        },
      }),
    onSuccess: () => {
      toast.success("Usuário criado");
      setForm({
        email: "",
        password: "",
        nome: "",
        role: "cliente",
      });
      setOpen(false);
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <UserPlus className="mr-2 h-4 w-4" /> Novo usuário
        </Button>
      </DialogTrigger>
      <DialogContent
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            mut.mutate();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Criar usuário</DialogTitle>
          <DialogDescription>
            O usuário receberá acesso imediato (email já confirmado). Administradores têm acesso a
            todos os tenants automaticamente.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <Label>Nome</Label>{" "}
              <FieldHelp text="Nome usado para identificar este registro na página de usuarios." />
            </div>
            <Input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <Label>Email</Label> <FieldHelp text="Defina o valor de Email para este registro." />
            </div>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <Label>Senha</Label>{" "}
              <FieldHelp text="Credencial de autenticação. Guarde em local seguro e evite reutilizá-la." />
            </div>
            <Input
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="mín. 8 caracteres"
            />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <Label>Perfil</Label>{" "}
              <FieldHelp text="Defina o valor de Perfil para este registro." />
            </div>
            <Select
              value={form.role}
              onValueChange={(v) => setForm({ ...form, role: v as "admin" | "cliente" })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cliente">cliente</SelectItem>
                <SelectItem value="admin">admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button
            disabled={!form.email || !form.password || !form.nome || mut.isPending}
            onClick={() => mut.mutate()}
          >
            Criar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
