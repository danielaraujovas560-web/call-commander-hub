const { prepareMutation } = require("../services/audit-transaction");
const {
  auditedWrite,
  invalid,
  writeError,
  panelUser,
  observeEffect,
} = require("../services/audited-write");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const { randomBytes } = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

const {
  SOUNDS_BASE = "/var/lib/asterisk/sounds/",
  MOH_BASE = "/var/lib/asterisk/moh",
  FFMPEG_BIN = "ffmpeg",
  FFPROBE_BIN = "ffprobe",
} = process.env;

// -----------------------------------------------------------------------------
// Verifica se o WAV já está no formato aceito pelo PABX
// -----------------------------------------------------------------------------
async function isAlreadyPabxWav(filePath) {
  try {
    const { stdout } = await execFileAsync(FFPROBE_BIN, [
      "-v",
      "error",
      "-select_streams",
      "a:0",
      "-show_entries",
      "stream=sample_rate,channels,codec_name",
      "-of",
      "json",
      filePath,
    ]);

    const info = JSON.parse(stdout);
    const stream = info.streams && info.streams[0];

    if (!stream) return false;

    return (
      String(stream.sample_rate) === "8000" &&
      Number(stream.channels) === 1 &&
      stream.codec_name === "pcm_s16le"
    );
  } catch {
    return false;
  }
}

// -----------------------------------------------------------------------------
// GET /audios
// -----------------------------------------------------------------------------
router.get("/audios", async (req, res) => {
  const tenant = req.tenantId;

  if (!tenant) {
    return res.status(401).json({
      error: "Tenant não identificado.",
    });
  }

  const { tipo } = req.query;

  try {
    let query = "SELECT * FROM audios WHERE tenant_id = ?";
    const params = [tenant];

    if (tipo && ["normal", "musica_espera"].includes(tipo)) {
      query += " AND tipo = ?";
      params.push(tipo);
    }

    query += " ORDER BY created_at ASC";

    const [audios] = await pool.query(query, params);

    const audiosComStatus = await Promise.all(
      audios.map(async (audio) => {
        let filePath;

        if (audio.tipo === "normal") {
          // Áudio normal:
          // /var/lib/asterisk/sounds/t1/a1-Fora-Horario.wav
          filePath = path.join(SOUNDS_BASE, `t${tenant}`, `${audio.audio_identifier}.wav`);
        } else {
          // MOH:
          // /var/lib/asterisk/moh/t1/m1-alterado-.../a1-alterado-....wav
          filePath = path.join(
            MOH_BASE,
            `t${tenant}`,
            audio.moh_name,
            `${audio.audio_identifier}.wav`,
          );
        }

        let existeNoDisco = false;

        try {
          await fs.access(filePath);
          existeNoDisco = true;
        } catch {
          existeNoDisco = false;
        }

        return {
          ...audio,
          existe_no_disco: existeNoDisco,
        };
      }),
    );

    const audiosValidos = audiosComStatus.filter((audio) => audio.existe_no_disco);

    return res.json({
      audios: audiosValidos,
    });
  } catch (e) {
    return res.status(500).json({
      error: String(e.message || e),
    });
  }
});

// -----------------------------------------------------------------------------
// POST /audios/:tipo
// -----------------------------------------------------------------------------
router.post("/audios/:tipo", panelUser, async (req, res) => {
  const tenant = req.tenantId;

  if (!tenant) {
    return res.status(401).json({
      error: "Tenant não identificado.",
    });
  }

  const { tipo } = req.params;

  if (!["normal", "musica_espera"].includes(tipo)) {
    return res.status(400).json({
      error: "Tipo de áudio inválido. Use 'normal' ou 'musica_espera'.",
    });
  }

  const { display_name, extensao, conteudo_base64 } = req.body || {};

  const ext = String(extensao || "")
    .toLowerCase()
    .replace(/^\./, "");

  if (
    typeof display_name !== "string" ||
    !display_name.trim() ||
    display_name.trim().length > 100
  ) {
    return res.status(400).json({
      error: "Nome do áudio é obrigatório.",
    });
  }

  if (!["wav", "mp3"].includes(ext)) {
    return res.status(400).json({
      error: "Envie um arquivo WAV ou MP3.",
    });
  }

  if (typeof conteudo_base64 !== "string" || !conteudo_base64) {
    return res.status(400).json({
      error: "Arquivo obrigatório.",
    });
  }

  // ---------------------------------------------------------------------------
  // Identificadores
  //
  // Arquivo normal:
  //   a1-alterado-30-09-26-16-35.wav
  //
  // Pasta MOH:
  //   m1-alterado-30-09-26-16-35
  //
  // Arquivo MOH:
  //   a1-alterado-30-09-26-16-35.wav
  // ---------------------------------------------------------------------------

  const agora = new Date();

  const dia = String(agora.getDate()).padStart(2, "0");
  const mes = String(agora.getMonth() + 1).padStart(2, "0");
  const ano = String(agora.getFullYear()).slice(-2);
  const hora = String(agora.getHours()).padStart(2, "0");
  const minuto = String(agora.getMinutes()).padStart(2, "0");

  const identificadorBase = `alterado-${dia}-${mes}-${ano}-${hora}-${minuto}`;

  // O identifier do banco é exatamente o nome-base do arquivo.
  const audioIdentifier = `a${tenant}-${identificadorBase}`;

  // O nome da pasta MOH possui o prefixo m + tenant,
  // mas NÃO recebe o "a1-" do arquivo.
  const mohName = tipo === "musica_espera" ? `m${tenant}-${identificadorBase}` : null;

  let dir;

  if (tipo === "normal") {
    dir = path.join(SOUNDS_BASE, `t${tenant}`);
  } else {
    dir = path.join(MOH_BASE, `t${tenant}`, mohName);
  }

  // O nome físico do arquivo é exatamente o audioIdentifier.
  const finalPath = path.join(dir, `${audioIdentifier}.wav`);

  const token = randomBytes(12).toString("hex");

  const inputPath = path.join(dir, `.upload-${token}-in.${ext}`);

  const outputPath = path.join(dir, `.upload-${token}-out.wav`);

  let finalFileCreated = false;

  try {
    await fs.mkdir(dir, {
      recursive: true,
    });

    // -------------------------------------------------------------------------
    // Verifica conflito
    // -------------------------------------------------------------------------

    try {
      await fs.access(finalPath);

      return res.status(409).json({
        error: "Já existe um áudio com esse identificador neste tenant.",
      });
    } catch (e) {
      if (e.code !== "ENOENT") {
        throw e;
      }
    }

    // -------------------------------------------------------------------------
    // Salva upload temporário
    // -------------------------------------------------------------------------

    const content = Buffer.from(conteudo_base64, "base64");

    if (!content.length) {
      return res.status(400).json({
        error: "Arquivo vazio ou inválido.",
      });
    }

    await fs.writeFile(inputPath, content, {
      flag: "wx",
    });

    // -------------------------------------------------------------------------
    // Conversão
    // -------------------------------------------------------------------------

    let needsConversion = true;

    if (ext === "wav") {
      needsConversion = !(await isAlreadyPabxWav(inputPath));
    }

    if (needsConversion) {
      await execFileAsync(FFMPEG_BIN, [
        "-y",
        "-i",
        inputPath,
        "-ar",
        "8000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        "-af",
        "highpass=f=200,lowpass=f=3400",
        outputPath,
      ]);

      await fs.link(outputPath, finalPath);
    } else {
      await fs.link(inputPath, finalPath);
    }

    finalFileCreated = true;

    // -------------------------------------------------------------------------
    // Banco
    //
    // audio_identifier = exatamente o nome-base do arquivo
    // -------------------------------------------------------------------------

    await auditedWrite(pool, req, res, async (conn) => {
      await conn.query(
        "INSERT INTO audios (audio_identifier,display_name,tipo,moh_name,tenant_id) VALUES (?,?,?,?,?)",
        [audioIdentifier, display_name.trim(), tipo, mohName, tenant],
      );
      if (tipo === "musica_espera") {
        await conn.query("INSERT INTO musiconhold (tenant_id,name,directory) VALUES (?,?,?)", [
          tenant,
          mohName,
          `t${tenant}/${mohName}`,
        ]);
      }
      const mutation = await prepareMutation(conn, req, "audio.create", audioIdentifier, {
        operation: "create",
      });
      return { mutation, status: 201 };
    });
    finalFileCreated = false;
    return res.status(201).json({
      ok: true,
      audio_identifier: audioIdentifier,
      display_name: display_name.trim(),
      moh_name: mohName,
    });
  } catch (e) {
    // Se o banco falhar depois de criar o arquivo,
    // remove o arquivo criado.
    if (finalFileCreated && !res.locals.adminAudit?.auditCommitted) {
      await fs
        .rm(finalPath, {
          force: true,
        })
        .catch(() => {});
    }

    if (e.code === "EEXIST") {
      return res.status(409).json({
        error: "Já existe um áudio com esse identificador neste tenant.",
      });
    }

    return res.status(500).json({
      error: "Não foi possível processar o áudio.",
    });
  } finally {
    await Promise.all([
      fs
        .rm(inputPath, {
          force: true,
        })
        .catch(() => {}),

      fs
        .rm(outputPath, {
          force: true,
        })
        .catch(() => {}),
    ]);
  }
});

// -----------------------------------------------------------------------------
// PUT /audios/:audio_identifier
// -----------------------------------------------------------------------------
router.put("/audios/:audio_identifier", panelUser, async (req, res) => {
  const tenant = req.tenantId;

  if (!tenant) {
    return res.status(401).json({
      error: "Tenant não identificado.",
    });
  }

  const audioIdentifier = req.params.audio_identifier;
  const { display_name } = req.body || {};

  if (!audioIdentifier) {
    return res.status(400).json({
      error: "Identificador do áudio não informado.",
    });
  }

  if (
    typeof display_name !== "string" ||
    !display_name.trim() ||
    display_name.trim().length > 100
  ) {
    return res.status(400).json({
      error: "Nome do áudio é obrigatório.",
    });
  }

  const cleanDisplayName = display_name.trim();

  try {
    await auditedWrite(pool, req, res, async (conn) => {
      const mutation = await prepareMutation(conn, req, "audio.update", audioIdentifier);
      await conn.query(
        "UPDATE audios SET display_name=? WHERE tenant_id=? AND audio_identifier=?",
        [cleanDisplayName, tenant, audioIdentifier],
      );
      return { mutation };
    });
    res.json({ ok: true, audio_identifier: audioIdentifier, display_name: cleanDisplayName });
  } catch (error) {
    return writeError(res, error);
  }
});

router.delete("/audios/:audio_identifier", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  const id = req.params.audio_identifier;
  try {
    const audio = await auditedWrite(pool, req, res, async (conn) => {
      const mutation = await prepareMutation(conn, req, "audio.delete", id, {
        operation: "delete",
      });
      const row = mutation.before;
      if (!/^[a-z0-9_-]+$/i.test(row.audio_identifier))
        throw invalid(409, "Identificador de áudio inválido.");
      const [used] = await conn.query(
        `SELECT 1 FROM uras WHERE tenant_id=? AND audio=?
         UNION ALL SELECT 1 FROM pesquisa_perguntas p JOIN pesquisa_satisfacao s ON s.id=p.id_pesquisa
           WHERE s.tenant_id=? AND p.audio=?
         UNION ALL SELECT 1 FROM roteamento WHERE tenant_id=? AND tipo_destino='AUDIO' AND destino=?
         UNION ALL SELECT 1 FROM regra_horario WHERE tenant_id=? AND
           ((acao_dentro='AUDIO' AND destino_dentro=?) OR (acao_fora='AUDIO' AND destino_fora=?))
         LIMIT 1`,
        [tenant, id, tenant, id, tenant, id, tenant, id, id],
      );
      if (used.length)
        throw invalid(409, "Áudio vinculado a URA, pesquisa, roteamento ou horário.");
      if (row.tipo === "musica_espera") {
        if (!row.moh_name || !/^[a-z0-9_-]+$/i.test(row.moh_name))
          throw invalid(409, "Pasta de música inválida.");
        const [queues] = await conn.query(
          "SELECT 1 FROM queues WHERE tenant_id=? AND musiconhold=? LIMIT 1 FOR UPDATE",
          [String(tenant), row.moh_name],
        );
        if (queues.length) throw invalid(409, "Música em uso por uma fila.");
        await conn.query("DELETE FROM musiconhold WHERE tenant_id=? AND name=?", [
          tenant,
          row.moh_name,
        ]);
      }
      await conn.query("DELETE FROM audios WHERE tenant_id=? AND audio_identifier=?", [tenant, id]);
      return { mutation, value: row };
    });
    const removed = await observeEffect(req, "audio.cleanup", id, async () => {
      const moh = audio.tipo === "musica_espera";
      const dir = moh
        ? path.join(MOH_BASE, `t${tenant}`, audio.moh_name)
        : path.join(SOUNDS_BASE, `t${tenant}`);
      await fs.rm(path.join(dir, audio.audio_identifier + ".wav"), { force: true });
      if (moh)
        await fs.rmdir(dir).catch((error) => {
          if (error.code !== "ENOENT") throw error;
        });
    });
    res.json({ ok: true, cleanupPending: !removed });
  } catch (error) {
    return writeError(res, error);
  }
});

module.exports = router;
