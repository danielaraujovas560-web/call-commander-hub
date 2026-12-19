const fs = require("node:fs"),
  path = require("node:path");
function createNotificationBaileys({ root, load = () => import("@whiskeysockets/baileys") } = {}) {
  let sock = null,
    status = "disconnected",
    qr = null,
    number = null,
    stopped = true,
    retry = null,
    starting = null;
  const folder = path.join(root, "notification-baileys");
  async function connect() {
    if (starting) return starting;
    if (!stopped && ["connected", "connecting", "qr_ready"].includes(status)) return state();
    stopped = false;
    status = "connecting";
    qr = null;
    starting = (async () => {
      try {
        fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
        const m = await load(),
          pino = require("pino"),
          QRCode = require("qrcode");
        const { state: auth, saveCreds } = await m.useMultiFileAuthState(folder);
        let version;
        try {
          version = (await m.fetchLatestWaWebVersion?.({}))?.version;
        } catch {}
        if (!version) {
          try {
            version = (await m.fetchLatestBaileysVersion?.())?.version;
          } catch {}
        }
        if (stopped) return;
        const socket = m.default({
          ...(version ? { version } : {}),
          browser: m.Browsers.macOS("Chrome"),
          auth,
          logger: pino({ level: "silent" }),
          printQRInTerminal: false,
          syncFullHistory: false,
          generateHighQualityLinkPreview: false,
        });
        sock = socket;
        socket.ev.on("creds.update", saveCreds);
        socket.ev.on("connection.update", async (u) => {
          if (stopped || sock !== socket) return;
          if (u.qr) {
            try {
              const image = await QRCode.toDataURL(u.qr, { width: 260, margin: 1 });
              if (!stopped && sock === socket && status !== "connected") {
                qr = image;
                status = "qr_ready";
              }
            } catch {}
          }
          if (u.connection === "open") {
            status = "connected";
            qr = null;
            number = socket.user?.id?.split(":")[0]?.split("@")[0] || null;
          }
          if (u.connection === "close") {
            status = "disconnected";
            qr = null;
            sock = null;
            const loggedOut =
              u.lastDisconnect?.error?.output?.statusCode === m.DisconnectReason.loggedOut;
            if (loggedOut) {
              stopped = true;
              fs.rmSync(folder, { recursive: true, force: true });
            } else if (!stopped) {
              retry = setTimeout(() => {
                retry = null;
                void connect();
              }, 10000);
              retry.unref?.();
            }
          }
        });
      } catch {
        status = "disconnected";
        sock = null;
        if (!stopped) {
          retry = setTimeout(() => {
            retry = null;
            void connect();
          }, 15000);
          retry.unref?.();
        }
      }
    })().finally(() => {
      starting = null;
    });
    await starting;
    return state();
  }
  function state() {
    return { status, qrBase64: qr, number };
  }
  async function disconnect() {
    stopped = true;
    clearTimeout(retry);
    retry = null;
    const s = sock;
    sock = null;
    status = "disconnected";
    qr = null;
    number = null;
    if (s) {
      try {
        await s.logout();
      } catch {}
      try {
        s.end();
      } catch {}
    }
    fs.rmSync(folder, { recursive: true, force: true });
    return state();
  }
  async function send(phone, message) {
    if (status !== "connected" || !sock) throw Error("Baileys desconectado");
    let digits = String(phone).replace(/\D/g, "");
    if (digits.length === 10 || digits.length === 11) digits = "55" + digits;
    if (!/^\d{12,15}$/.test(digits)) throw Error("Destinatário inválido");
    const jid = digits + "@s.whatsapp.net";
    const found = await sock.onWhatsApp(jid);
    if (!found?.some((x) => x.exists)) throw Error("Número não encontrado");
    await sock.sendMessage(jid, { text: message });
  }
  return { connect, disconnect, state, send };
}
module.exports = { createNotificationBaileys };
