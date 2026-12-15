// pabx-agent — mini servidor HTTP que conversa com seu MariaDB Asterisk.
// Autentica via HMAC-SHA256 (compatível com src/lib/agent.server.ts do Lovable).

require("dotenv").config();
const express = require("express");
const rateLimit = require("express-rate-limit");

const hmacMiddleware = require("./middleware/hmac");
const requireJwt = require("./middleware/jwt");
const tenantMiddleware = require("./middleware/auth-middle");
const pool = require("./config/db");
const { restoreQueueMembers } = require("./utils/queue-restore");
const { createMobilePushRouter } = require("./routes/mobilePush");
const { iniciarMobileCallMonitor } = require("./services/mobileCallMonitor");
const { startLogControl } = require("./utils/log-control");
const { restoreConnectedSessions } = require("./providers/baileys");
const { startHepCollector, vincularCallIdLinkedId } = require("./services/hep-collector");

// Rotas
const interno = require("./routes/interno");
const health = require("./routes/health");
const tenantRoutes = require("./routes/tenant");
const authRoutesClient = require("./routes/auth");
const authRoutesRamalWeb = require("./routes/auth-web");
const auditLogs = require("./routes/audit");
const configGeral = require("./routes/config-geral");
const adminUsersRoutes = require("./routes/admin-users");
const adminTenantRoutes = require("./routes/admin-tenants");
const dashboard = require("./routes/dashboard");
const clientes = require("./routes/clientes");
const integracoes = require("./routes/integracoes");
const ramaisWeb = require("./routes/ramal-web");
const ramais = require("./routes/ramal");
const conferencias = require("./routes/conferencia");
const troncos = require("./routes/tronco");
const filas = require("./routes/fila");
const filasAgentes = require("./routes/fila-agente");
const endpointStatus = require("./routes/endpoint-status");
const blacklist = require("./routes/blacklist");
const cdr = require("./routes/cdr");
const uras = require("./routes/ura");
const urasOpcoes = require("./routes/ura-opcoes");
const ia = require("./routes/ia");
const regrasDialplan = require("./routes/regras.js");
const roteamento = require("./routes/roteamento");
const regraHorario = require("./routes/regra-horario");
const horarioRamais = require("./routes/horario-ramais");
const horarioRamaisMembros = require("./routes/horario-ramais-membros");
const pesquisaSatisfacao = require("./routes/pesquisa-satisfacao");
const gravacoes = require("./routes/gravacao");
const audios = require("./routes/audios");
const firewall = require("./routes/firewall");
const siptrace = require("./routes/siptrace");

const {
  onAmiEvent,
  amiCommand,
  queueAdd,
  queueRefresh,
  onAmiConnect,
  getQueueStatus,
  inicializarFirewallAmi,
} = require("./ami");
const { iniciarMonitor, reconciliarEstadoRamais } = require("./ramal-monitor");
const { connectARI, setAriClientHandler } = require("./ari");
const { iniciar: iniciarConfbridgeMonitor } = require("./services/confbridgeMonitor");

const { PABX_AGENT_SECRET, JWT_SECRET, PORT = "8787" } = process.env;

if (!PABX_AGENT_SECRET || PABX_AGENT_SECRET.length < 16) {
  console.error("PABX_AGENT_SECRET ausente ou curto demais (>=16 chars). Edite .env e reinicie.");
  process.exit(1);
}

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error("JWT_SECRET ausente ou curto demais. Edite .env e reinicie.");
  process.exit(1);
}

function amiQueueReloadAll() {
  return amiCommand("queue reload all").catch((e) => {
    console.error("[ami] queue reload all falhou:", e.message || e);
  });
}

// Função auxiliar para mapear o status atual das filas via AMI
async function getActiveQueueMembers() {
  return new Promise((resolve) => {
    const activeMembers = new Set();

    // Evento que traz cada membro ativo na fila
    function onQueueMember(evt) {
      // Ex: evt.queue e evt.interface (ex: PJSIP/19999)
      if (evt.queue && evt.interface) {
        activeMembers.add(`${evt.queue}|${evt.interface}`);
      }
    }

    // Evento que avisa quando acabou a listagem do QueueStatus
    function onQueueStatusComplete(evt) {
      cleanup();
      resolve(activeMembers);
    }

    function cleanup() {
      ami.removeListener("queuemember", onQueueMember);
      ami.removeListener("queuestatuscomplete", onQueueStatusComplete);
    }

    ami.on("queuemember", onQueueMember);
    ami.on("queuestatuscomplete", onQueueStatusComplete);

    // Dispara o comando QueueStatus para o Asterisk
    ami.action({ Action: "QueueStatus" }, (err) => {
      if (err) {
        cleanup();
        resolve(new Set()); // Se falhar, retorna vazio para garantir o restore tradicional
      }
    });

    // Timeout de segurança caso o Asterisk demore a responder
    setTimeout(() => {
      cleanup();
      resolve(activeMembers);
    }, 4000);
  });
}

iniciarMobileCallMonitor();
startHepCollector(Number(process.env.HEP_PORT || 9060));
onAmiEvent((evt) => {
  if (evt?.event === "UserEvent" && evt?.userevent === "SipLink" && evt?.callid && evt?.linkedid) {
    console.log(`[HEP Link] CallID=${evt.callid} -> LinkedID=${evt.linkedid}`);
    vincularCallIdLinkedId(evt.callid, evt.linkedid);
  }
});
console.log("[HEP] Listener AMI UserEvent(SipLink) registrado via onAmiEvent.");

let restauracaoFilasEmAndamento = null;

onAmiConnect(async () => {
  if (restauracaoFilasEmAndamento) {
    console.log("[queue-restore] restauração já em andamento; ignorando callback duplicado.");
    return restauracaoFilasEmAndamento;
  }

  restauracaoFilasEmAndamento = (async () => {
    console.log("[queue-restore] AMI conectado.");

    try {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      console.log("[queue-restore] recarregando parâmetros das filas...");
      await amiQueueReloadAll();

      await new Promise((resolve) => setTimeout(resolve, 1000));
      await restoreQueueMembers();

      console.log("[queue-restore] Restauração concluída.");
    } catch (err) {
      console.error("[queue-restore] Erro:", err);
    } finally {
      restauracaoFilasEmAndamento = null;
    }
  })();

  return restauracaoFilasEmAndamento;
});

const app = express();
const { trustLocalProxy, requestIngress, jsonBody, parserError } = require("./middleware/request-ingress");
app.set("trust proxy", trustLocalProxy);
app.use(
  rateLimit({
    windowMs: 60_000,
    limit: 240,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

app.use(requestIngress());
app.use(jsonBody(express, hmacMiddleware.markJsonPayload));

app.use(hmacMiddleware);
app.use(health);
app.use(interno);
app.use(authRoutesClient);
app.use(authRoutesRamalWeb);

// Tudo para baixo, usa JWT
app.use(requireJwt);
app.use(require("./middleware/admin-audit").auditMiddleware(require("./services/admin-audit-instance"),{pool}));
app.use(require("./routes/admin-audit"));
app.use(adminUsersRoutes);
app.use(adminTenantRoutes);
app.use(firewall);
app.use(siptrace);
app.use(require("./routes/diagnostics"));
app.use(clientes);
app.use(configGeral);

app.use(tenantMiddleware);
app.use("/api/mobile-push", createMobilePushRouter({ pool }));
app.use(tenantRoutes);
app.use(auditLogs);
app.use(dashboard);
app.use(integracoes);
app.use(ramaisWeb);
app.use(ramais);
app.use(conferencias);
app.use(require("./routes/conferencia-softphone"));
app.use(require("./routes/confbridge-controle"));
app.use(troncos);
app.use(endpointStatus);
app.use(filas);
app.use(filasAgentes);
app.use(blacklist);
app.use(cdr);
app.use(uras);
app.use(urasOpcoes);
app.use(ia);
app.use(regrasDialplan);
app.use(roteamento);
app.use(regraHorario);
app.use(horarioRamais);
app.use(horarioRamaisMembros);
app.use(pesquisaSatisfacao);
app.use(gravacoes);
app.use(audios);

app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (parserError(err, res)) return;
  console.error("[HTTP] Falha no processamento da requisição.");
  res.status(500).json({ error: "internal" });
});

const agentHost=process.env.PABX_AGENT_HOST || (process.env.DIAGNOSTICS_SIMULATION==="true"?"127.0.0.1":"::");
const server = app.listen(Number(PORT), agentHost, () => {
  void require("./services/admin-audit-instance").init().catch(()=>console.warn("[Audit] MariaDB indisponível; registros poderão falhar."));
  require("./services/audit-retention-instance").start();
  console.log(`[pabx-agent] ouvindo em ${agentHost}:${PORT}`);
  void require("./services/diagnostics").notificationService.start().catch(e=>console.error("[Diagnostics] Inicialização indisponível:",e.message));
});

iniciarConfbridgeMonitor({
  server: server,
  jwtSecret: JWT_SECRET,
});

// Infraestrutura independente: firewall e ARI não dependem do ciclo de reconexão do AMI.
inicializarFirewallAmi().catch((err) => {
  console.error("[firewall] falha na inicialização:", err.message || err);
});

const {createReadyHandler}=require("./utils/ari-ready-handler");
setAriClientHandler(createReadyHandler({
  initialize:client=>iniciarMonitor(client,server,pool.query.bind(pool)),
  reconcile:client=>{
    console.log("[BOOT] ARI recuperado; reconstruindo presença e chamadas ativas...");
    return reconciliarEstadoRamais(client,pool.query.bind(pool));
  },
  onInitialized:()=>console.log("[BOOT] Monitor de ramais inicializado."),
  onReconciled:()=>console.log("[BOOT] Estado dos ramais e chamadas reconciliado."),
}));

(async () => {
  try {
    console.log("[BOOT] iniciando conexão ARI independente do AMI...");
    await connectARI();
  } catch (err) {
    console.error("[BOOT] Falha na inicialização ARI/monitor:", err);
  }
})();

startLogControl();

restoreConnectedSessions();
