const { isIP } = require("node:net");

const MiB = 1024 * 1024;
const loopback = /^(?:127\.|::ffff:127\.)/;
const upload = /^\/audios\/(normal|musica_espera)\/?$/i;

// The local proxy appends the client address to X-Forwarded-For.
function trustLocalProxy(address, hop) {
  return hop === 0 && isIP(address) !== 0 && (address === "::1" || loopback.test(address));
}

function requestIngress(configured = process.env.PABX_DIRECT_ORIGINS) {
  const origins =
    configured === undefined
      ? null
      : new Set(
          configured
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean),
        );
  return (req, res, next) => {
    const origin = req.headers.origin;
    // Signed panel traffic is server-to-server. Keep mobile CORS headers at Nginx.
    if (origin !== undefined && origins && !origins.has(origin)) {
      return res.status(403).json({ error: "Origem não autorizada." });
    }
    return next();
  };
}

function audioLimit(configured = process.env.AUDIO_UPLOAD_LIMIT) {
  const match = /^([1-9][0-9]?)mb$/i.exec(configured || "");
  if (match && Number(match[1]) <= 64) return Number(match[1]) * MiB;
  if (configured !== undefined) console.warn("[HTTP] AUDIO_UPLOAD_LIMIT inválido. Usando 32 MiB.");
  return 32 * MiB;
}

function jsonBody(
  express,
  verify,
  { limit = audioLimit(), jwtSecret = process.env.JWT_SECRET } = {},
) {
  const api = express.json({ limit: MiB, inflate: false, verify });
  const audio = express.json({ limit, inflate: false, verify });
  let activeUploads = 0;

  return (req, res, next) => {
    if (req.method !== "POST" || !upload.test(req.path)) return api(req, res, next);
    const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization || "");
    if (!bearer || !/^[a-f0-9]{64}$/.test(req.headers["x-signature-v2"] || "")) {
      return res.status(401).json({ error: "Autenticação obrigatória para enviar áudio." });
    }
    try {
      const claims = require("jsonwebtoken").verify(bearer[1], jwtSecret, {
        algorithms: ["HS256"],
      });
      if (require("../services/access").identity(claims) !== "user") throw Error();
    } catch {
      return res.status(401).json({ error: "Sessão inválida." });
    }
    if (activeUploads >= 2) {
      res.set("Retry-After", "5");
      return res.status(429).json({ error: "Há outros envios de áudio em andamento." });
    }
    activeUploads++;
    res.once("close", () => {
      activeUploads--;
    });
    return audio(req, res, next);
  };
}

function parserError(error, res) {
  const response = {
    "entity.too.large": [413, "O conteúdo excede o limite desta rota."],
    "entity.parse.failed": [400, "O corpo da requisição deve conter JSON válido."],
    "request.size.invalid": [400, "Tamanho da requisição inválido."],
    "request.aborted": [400, "Requisição interrompida."],
    "encoding.unsupported": [415, "Codificação do corpo não suportada."],
    "charset.unsupported": [415, "Conjunto de caracteres não suportado."],
  }[error.type];
  if (!Array.isArray(response)) return false;
  res.status(response[0]).json({ error: response[1] });
  return true;
}

module.exports = { trustLocalProxy, requestIngress, jsonBody, parserError };
