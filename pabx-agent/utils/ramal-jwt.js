const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET;

function gerarTokenRamal(ramal, sid) {
  if (!/^[1-9][0-9]*$/.test(sid)) throw Error("Sessão inválida.");
  return jwt.sign(
    {
      sub: String(ramal.endpoint_id),
      endpoint_id: String(ramal.endpoint_id),
      tenant_id: ramal.tenant_id,
      type: "ramal",
      sid,
    },
    JWT_SECRET,
    {
      expiresIn: "8h",
    },
  );
}

module.exports = {
  gerarTokenRamal,
};
