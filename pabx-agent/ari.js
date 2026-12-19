const ari = require("ari-client");
const logger = require("./utils/logger");

const ARI_URL = process.env.ARI_URL;
const ARI_USER = process.env.ARI_USER;
const ARI_PASSWORD = process.env.ARI_PASSWORD;
const ARI_APP_NAME = process.env.ARI_APP_NAME;

let client = null;
let websocketStatus = "unknown";
let connecting = null;
let onClientReady = null;
let replacementScheduled = false;

function setAriClientHandler(handler) {
  onClientReady = handler;
}

async function notificarClientePronto(ariClient, reconectado) {
  if (typeof onClientReady !== "function") return;
  try {
    await onClientReady(ariClient, { reconectado });
  } catch (err) {
    logger.error("[ARI] erro no callback de inicialização/reconciliação.");
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connectARI() {
  if (client) return client;
  if (connecting) return connecting;

  connecting = (async () => {
    while (!client) {
      let retire;
      try {
        logger.debug("[ARI] conectando...");
        const candidate = await ari.connect(ARI_URL, ARI_USER, ARI_PASSWORD);
        let retired = false;
        let recovering = false;
        retire = () => {
          if (retired) return;
          retired = true;
          candidate.removeListener("WebSocketConnected", connected);
          candidate.removeListener("WebSocketReconnecting", reconnecting);
          candidate.removeListener("WebSocketMaxRetries", exhausted);
          try {
            candidate.stop?.();
          } catch {
            logger.warn("[ARI] falha ao encerrar cliente anterior.");
          }
        };
        function connected() {
          if (retired) return;
          websocketStatus = "online";
          const shouldReconcile = recovering && client === candidate;
          recovering = false;
          if (!shouldReconcile) return;
          logger.info("[ARI] WebSocket reconectado; reconciliando estado dos ramais...");
          void notificarClientePronto(candidate, true);
        }
        function reconnecting() {
          if (retired) return;
          recovering = true;
          websocketStatus = "unavailable";
          logger.warn("[ARI] WebSocket desconectado; tentando reconectar.");
        }
        function exhausted() {
          const wasActive = client === candidate;
          retire();
          websocketStatus = "unavailable";
          if (!wasActive || replacementScheduled) return;
          client = null;
          replacementScheduled = true;
          logger.warn("[ARI] limite de reconexões atingido; substituindo o cliente.");
          setTimeout(async () => {
            replacementScheduled = false;
            try {
              if (connecting) await connecting;
              await connectARI();
            } catch {
              logger.error("[ARI] falha ao substituir cliente.");
            }
          }, 5000);
        }

        registrarEventosARI(candidate);
        candidate.on("WebSocketConnected", connected);
        candidate.on("WebSocketReconnecting", reconnecting);
        candidate.on("WebSocketMaxRetries", exhausted);
        websocketStatus = "unknown";
        // Observe events from all Asterisk contexts.
        await candidate.start(ARI_APP_NAME, true);
        if (retired) throw Error("Cliente ARI encerrado durante inicialização");
        client = candidate;
        if (!recovering) websocketStatus = "online";
        logger.info("[ARI] conectado ao Asterisk");
        await notificarClientePronto(candidate, false);
        // The replacement timer owns the next connection if the socket expired
        // while application initialization was still awaiting MariaDB.
        return client;
      } catch {
        retire?.();
        websocketStatus = "unavailable";
        logger.error("[ARI] falha ao conectar; nova tentativa em 5 segundos.");
        await delay(5000);
      }
    }

    return client;
  })();

  try {
    return await connecting;
  } finally {
    connecting = null;
  }
}

function registrarEventosARI(client) {
  client.on("EndpointStateChange", (event) => {
    logger.debug("[ARI][EndpointStateChange]", {
      endpoint: event.endpoint?.name,
      state: event.endpoint?.state,
    });
  });

  client.on("ChannelCreated", (event) => {
    logger.debug("[ARI][ChannelCreated]", {
      id: event.channel?.id,
      name: event.channel?.name,
    });
  });

  client.on("ChannelStateChange", (event) => {
    logger.debug("[ARI][ChannelStateChange]", {
      id: event.channel?.id,
      name: event.channel?.name,
      state: event.channel?.state,
    });
  });

  client.on("ChannelDestroyed", (event) => {
    logger.debug("[ARI][ChannelDestroyed]", {
      id: event.channel?.id,
      name: event.channel?.name,
      cause: event.cause,
      causeText: event.cause_txt,
    });
  });

  client.on("Dial", (event) => {
    logger.debug("[ARI][Dial]", {
      caller: event.caller?.name,
      peer: event.peer?.name,
      dialstatus: event.dialstatus,
      dialstring: event.dialstring,
    });
  });

  client.on("BridgeCreated", (event) => {
    logger.debug("[ARI][BridgeCreated]", event.bridge?.id);
  });

  client.on("BridgeDestroyed", (event) => {
    logger.debug("[ARI][BridgeDestroyed]", event.bridge?.id);
  });
}

module.exports = {
  connectARI,
  getDiagnosticsAri: () => ({ client, websocketStatus }),
  setAriClientHandler,
};
