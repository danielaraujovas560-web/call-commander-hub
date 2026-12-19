const https = require("node:https");
const dns = require("node:dns").promises;
const net = require("node:net");

const reserved = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
])
  reserved.addSubnet(address, prefix, "ipv4");

const publicV6 = new net.BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
for (const [address, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
])
  reserved.addSubnet(address, prefix, "ipv6");

function blocked(address) {
  const family = net.isIP(address);
  if (family === 4) return reserved.check(address, "ipv4");
  if (family !== 6 || !publicV6.check(address, "ipv6")) return true;
  return reserved.check(address, "ipv6");
}

function urlCheck(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw Error("URL HTTPS pública obrigatória");
  }
  const name = url.hostname.replace(/\.$/, "");
  if (
    url.protocol !== "https:" ||
    (url.port && url.port !== "443") ||
    url.username ||
    url.password ||
    url.hash ||
    url.href.length > 2048 ||
    name.length > 253 ||
    net.isIP(name) ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(name)
  )
    throw Error("URL HTTPS pública obrigatória");
  if (name === "localhost.localdomain" || /\.(?:local|internal|localhost|home\.arpa)$/i.test(name))
    throw Error("Destino local não permitido");
  return url;
}

function safePost(
  url,
  body,
  headers = {},
  method = "POST",
  { resolve = dns.lookup, request = https.request, timeoutMs = 5000 } = {},
) {
  const target = urlCheck(url);
  if (!["POST", "PUT"].includes(method)) throw Error("Método não autorizado");
  const payload = Buffer.from(JSON.stringify(body));
  if (payload.length > 16384) throw Error("Payload muito grande");

  const outbound = { "Content-Type": "application/json", "Content-Length": payload.length };
  const prohibited = new Set([
    "host",
    "connection",
    "content-length",
    "transfer-encoding",
    "content-type",
    "proxy-authorization",
    "proxy-connection",
    "cookie",
    "expect",
    "upgrade",
    "te",
    "trailer",
  ]);
  for (const [key, value] of Object.entries(headers)) {
    if (
      !/^[A-Za-z0-9-]{1,50}$/.test(key) ||
      prohibited.has(key.toLowerCase()) ||
      typeof value !== "string" ||
      value.length > 1024 ||
      /[\r\n]/.test(value)
    )
      throw Error("Header inválido");
    outbound[key] = value;
  }

  return new Promise((done, reject) => {
    let req,
      settled = false;
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else done();
    }
    const timer = setTimeout(() => {
      finish(Error("Tempo limite da entrega"));
      req?.destroy();
    }, timeoutMs);
    Promise.resolve()
      .then(() => resolve(target.hostname, { all: true, verbatim: true }))
      .then((addresses) => {
        if (settled) return;
        if (
          !addresses.length ||
          addresses.some((row) => net.isIP(row.address) !== row.family || blocked(row.address))
        )
          throw Error("Destino de rede não permitido");
        const pinned = addresses[0];
        req = request(
          target,
          {
            method,
            headers: outbound,
            agent: false,
            family: pinned.family,
            lookup: (_host, opts, callback) =>
              opts.all ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family),
          },
          (response) => {
            // The receiver accepted the request when it returned 2xx. Ignore its body.
            const status = response.statusCode;
            finish(status >= 200 && status < 300 ? null : Error("Resposta HTTP não aceita"));
            response.destroy();
          },
        );
        req.on("error", () => finish(Error("Falha na conexão HTTPS")));
        req.end(payload);
      })
      .catch((error) => finish(error));
  });
}
module.exports = { safePost, urlCheck, blocked };
