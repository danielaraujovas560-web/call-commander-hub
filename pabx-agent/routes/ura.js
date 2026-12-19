const { panelUser } = require("../services/audited-write");
const { prepareMutation, commitMutation } = require("../services/audit-transaction");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const fs = require("fs/promises");
const path = require("path");
const slugName = require("../utils/slug");

const { SOUNDS_BASE = "/var/lib/asterisk/sounds/" } = process.env;

router.get("/uras", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;

  try {
    const [rows] = await pool.query(
      `SELECT
          u.ura_identifier,
          u.nome,
          u.tipo,
          u.ia_id,
          u.saudacao_ia,
          u.audio,
          a.display_name,
          u.max_digits,
          u.tentativas,
          u.timeout,
          u.ativo
       FROM uras u
       LEFT JOIN audios a
         ON u.tenant_id = a.tenant_id
        AND u.audio = a.audio_identifier
       WHERE u.tenant_id = ?
       ORDER BY u.created_at ASC`,
      [tenant],
    );

    const uras = rows.map((r) => ({
      ...r,
      ativo: !!r.ativo,
    }));

    for (const u of uras) {
      const [opts] = await pool.query(
        `SELECT
            id,
            ura_identifier,
            chave,
            descricao,
            tipo_destino,
            destino
         FROM ura_opcoes
         WHERE ura_identifier = ?
         ORDER BY id`,
        [u.ura_identifier],
      );

      u.opcoes = opts.map((o) => ({
        ...o,
        tipo_destino: String(o.tipo_destino || "").toUpperCase(),
      }));
    }

    res.json({ uras });
  } catch (e) {
    res.status(500).json({
      error: String(e.message || e),
    });
  }
});

router.get("/uras/destinos", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;

  try {
    const [filas] = await pool.query(
      `SELECT
          name AS value,
          display_name AS label
       FROM filas
       WHERE tenant_id = ?
       ORDER BY display_name`,
      [String(tenant)],
    );

    const [uras] = await pool.query(
      `SELECT
          ura_identifier AS value,
          nome AS label
       FROM uras
       WHERE tenant_id = ?
       ORDER BY nome`,
      [tenant],
    );

    const [ramais] = await pool.query(
      `SELECT
          endpoint_id AS value,
          nome AS label,
          ramal
       FROM ramais
       WHERE tenant_id = ?
       ORDER BY endpoint_id`,
      [tenant],
    );

    const [troncos] = await pool.query(
      `SELECT
          tronco_pjsip AS value,
          nome AS label
       FROM troncos
       WHERE tenant_id = ?
       ORDER BY nome`,
      [tenant],
    );

    const [regras] = await pool.query(
      `SELECT
          regra_identifier AS value,
          nome AS label
       FROM regra_horario
       WHERE tenant_id = ?
       ORDER BY nome`,
      [tenant],
    );

    const [audios] = await pool.query(
      `SELECT
          audio_identifier AS value,
          display_name AS label
       FROM audios
       WHERE tenant_id = ?
         AND (tipo = 'normal' OR tipo IS NULL)
       ORDER BY display_name ASC`,
      [tenant],
    );

    res.json({
      filas,
      uras,
      ramais,
      troncos,
      regras,
      audios,
    });
  } catch (e) {
    console.error(e);

    res.status(500).json({
      error: String(e.message || e),
    });
  }
});

router.post("/uras", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;

  const { nome, tipo, ia_id, saudacao_ia, audio, max_digits, tentativas, timeout, ativo } =
    req.body || {};

  if (!nome) {
    return res.status(400).json({
      error: "O nome da URA é obrigatório",
    });
  }

  if (!tipo) {
    return res.status(400).json({
      error: "O tipo da URA é obrigatório",
    });
  }

  if (!["Normal", "IA"].includes(tipo)) {
    return res.status(400).json({
      error: "O tipo da URA deve ser Normal ou IA",
    });
  }

  if (tipo === "IA") {
    if (!ia_id || !saudacao_ia) {
      return res.status(400).json({
        error: "ia_id e saudacao_ia da URA são obrigatórios",
      });
    }
  } else {
    if (!audio || max_digits == null || tentativas == null || timeout == null) {
      return res.status(400).json({
        error: "audio, max_digits, tentativas e timeout da URA são obrigatórios",
      });
    }
  }

  const slug = slugName(nome);
  const uraIdentifier = `u${tenant}-${slug}`;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [parent] =
      tipo === "IA"
        ? await conn.query("SELECT id FROM ia WHERE tenant_id=? AND id=? FOR UPDATE", [
            tenant,
            ia_id,
          ])
        : await conn.query(
            "SELECT audio_identifier FROM audios WHERE tenant_id=? AND audio_identifier=? AND tipo='normal' FOR UPDATE",
            [tenant, audio],
          );
    if (!parent.length)
      throw Object.assign(Error("IA ou áudio não encontrado neste cliente."), { status: 400 });
    const [dup] = await conn.query(
      `SELECT ura_identifier
       FROM uras
       WHERE tenant_id = ?
         AND nome = ?
       LIMIT 1`,
      [tenant, nome],
    );

    if (dup.length) {
      await conn.rollback();
      return res.status(409).json({
        error: "Já existe uma URA com esse nome neste tenant",
      });
    }

    await conn.query(
      `INSERT INTO uras (
          ura_identifier,
          tenant_id,
          nome,
          tipo,
          ia_id,
          saudacao_ia,
          audio,
          max_digits,
          tentativas,
          timeout,
          ativo
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uraIdentifier,
        tenant,
        nome,
        tipo,
        tipo === "IA" ? ia_id : null,
        tipo === "IA" ? saudacao_ia : null,
        tipo === "Normal" ? audio : null,
        tipo === "Normal" ? Number(max_digits) : null,
        tipo === "Normal" ? Number(tentativas) : null,
        tipo === "Normal" ? Number(timeout) : null,
        ativo ? 1 : 0,
      ],
    );

    const mutation = await prepareMutation(conn, req, "ivrs.create", uraIdentifier, {
      operation: "create",
    });
    await commitMutation(conn, req, res, mutation);
    res.json({
      ok: true,
      ura_identifier: uraIdentifier,
    });
  } catch (e) {
    await conn.rollback();
    res.status(e.status || 500).json({ error: e.status ? e.message : "Falha ao cadastrar URA." });
  } finally {
    conn.release();
  }
});

router.put("/uras/:ura_identifier", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;

  const uraIdentifier = req.params.ura_identifier;

  const { nome, tipo, ia_id, saudacao_ia, audio, max_digits, tentativas, timeout, ativo } =
    req.body || {};

  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "ivrs.update", uraIdentifier, {
      operation: "update",
    });
    const [current] = await conn.query(
      `SELECT
          nome,
          tipo,
          ia_id,
          saudacao_ia,
          audio,
          max_digits,
          tentativas,
          timeout,
          ativo
       FROM uras
       WHERE tenant_id = ?
         AND ura_identifier = ?
       LIMIT 1`,
      [tenant, uraIdentifier],
    );

    if (!current.length) {
      return res.status(404).json({
        error: "URA não encontrada",
      });
    }

    const atual = current[0];

    const nomeNovo = nome ?? atual.nome;
    const tipoNovo = tipo ?? atual.tipo;

    if (!["Normal", "IA"].includes(tipoNovo)) {
      return res.status(400).json({
        error: "O tipo da URA deve ser Normal ou IA",
      });
    }

    /*
     * Validação conforme o tipo da URA
     */
    if (tipoNovo === "IA") {
      const iaNovo = ia_id ?? atual.ia_id;
      const saudacaoNova = saudacao_ia ?? atual.saudacao_ia;

      if (!iaNovo || !saudacaoNova) {
        return res.status(400).json({
          error: "ia_id e saudacao_ia da URA são obrigatórios",
        });
      }
    } else {
      const audioNovo = audio ?? atual.audio;
      const maxDigitsNovo = max_digits ?? atual.max_digits;
      const tentativasNova = tentativas ?? atual.tentativas;
      const timeoutNovo = timeout ?? atual.timeout;

      if (!audioNovo || maxDigitsNovo == null || tentativasNova == null || timeoutNovo == null) {
        return res.status(400).json({
          error: "audio, max_digits, tentativas e timeout da URA são obrigatórios",
        });
      }
    }

    /*
     * Verifica mudança de nome
     */
    const nomeMudou = nomeNovo !== atual.nome;

    let newIdentifier = uraIdentifier;

    if (nomeMudou) {
      const [dup] = await conn.query(
        `SELECT ura_identifier
         FROM uras
         WHERE tenant_id = ?
           AND nome = ?
           AND ura_identifier <> ?
         LIMIT 1`,
        [tenant, nomeNovo, uraIdentifier],
      );

      if (dup.length) {
        return res.status(409).json({
          error: "Já existe uma URA com esse nome neste tenant",
        });
      }

      newIdentifier = `u${tenant}-${slugName(nomeNovo)}`;
    }

    /*
     * Monta os valores de acordo com o tipo.
     *
     * Normal:
     *   ia_id = NULL
     *   saudacao_ia = NULL
     *
     * IA:
     *   audio = NULL
     *   max_digits = NULL
     *   tentativas = NULL
     *   timeout = NULL
     */
    let values;

    if (tipoNovo === "IA") {
      values = {
        nome: nomeNovo,
        tipo: "IA",
        ia_id: ia_id ?? atual.ia_id,
        saudacao_ia: saudacao_ia ?? atual.saudacao_ia,
        audio: null,
        max_digits: null,
        tentativas: null,
        timeout: null,
      };
    } else {
      values = {
        nome: nomeNovo,
        tipo: "Normal",
        ia_id: null,
        saudacao_ia: null,
        audio: audio ?? atual.audio,
        max_digits: max_digits !== undefined ? Number(max_digits) : atual.max_digits,
        tentativas: tentativas !== undefined ? Number(tentativas) : atual.tentativas,
        timeout: timeout !== undefined ? Number(timeout) : atual.timeout,
      };
    }

    /*
     * Atualiza a URA
     */
    await conn.query(
      `UPDATE uras
       SET
         nome = ?,
         tipo = ?,
         ia_id = ?,
         saudacao_ia = ?,
         audio = ?,
         max_digits = ?,
         tentativas = ?,
         timeout = ?,
         ativo = ?,
         ura_identifier = ?
       WHERE ura_identifier = ?
         AND tenant_id = ?`,
      [
        values.nome,
        values.tipo,
        values.ia_id,
        values.saudacao_ia,
        values.audio,
        values.max_digits,
        values.tentativas,
        values.timeout,
        ativo !== undefined ? (ativo ? 1 : 0) : atual.ativo,
        newIdentifier,
        uraIdentifier,
        tenant,
      ],
    );

    /*
     * Se o nome mudou, atualiza o vínculo das opções
     */
    if (nomeMudou) {
      await conn.query(
        `UPDATE ura_opcoes
         SET ura_identifier = ?
         WHERE ura_identifier = ?`,
        [newIdentifier, uraIdentifier],
      );
    }

    await commitMutation(conn, req, res, mutation, { newId: newIdentifier });
    committed = true;
    res.json({
      ok: true,
      ura_identifier: newIdentifier,
    });
  } catch (e) {
    res.status(e.status || 500).json({
      error: String(e.message || e),
    });
  } finally {
    if (!committed) await conn.rollback();
    conn.release();
  }
});

router.delete("/uras/:ura_identifier", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;

  const uraIdentifier = req.params.ura_identifier;

  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "ivrs.delete", uraIdentifier, {
      operation: "delete",
    });
    await conn.query(
      `DELETE FROM ura_opcoes
       WHERE ura_identifier = ?`,
      [uraIdentifier],
    );

    await conn.query(
      `DELETE FROM uras
       WHERE ura_identifier = ?
         AND tenant_id = ?`,
      [uraIdentifier, tenant],
    );

    await commitMutation(conn, req, res, mutation);
    committed = true;
    res.json({ ok: true });
  } catch (e) {
    res.status(e.status || 500).json({
      error: String(e.message || e),
    });
  } finally {
    if (!committed) await conn.rollback();
    conn.release();
  }
});

router.put("/uras/:ura_identifier/ativo", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;

  const uraIdentifier = req.params.ura_identifier;
  const { ativo } = req.body || {};

  if (!uraIdentifier || ![true, false, 0, 1].includes(ativo))
    return res.status(400).json({ error: "Informe a URA e um estado válido." });

  try {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const mutation = await prepareMutation(conn, req, "ivrs.active", uraIdentifier, {
        specAction: "ivrs.update",
      });
      await conn.query("UPDATE uras SET ativo=? WHERE ura_identifier=? AND tenant_id=?", [
        ativo ? 1 : 0,
        uraIdentifier,
        tenant,
      ]);
      await commitMutation(conn, req, res, mutation);
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }

    res.json({ ok: true });
  } catch (e) {
    res.status(e.status || 500).json({
      error: String(e.message || e),
    });
  }
});

module.exports = router;
