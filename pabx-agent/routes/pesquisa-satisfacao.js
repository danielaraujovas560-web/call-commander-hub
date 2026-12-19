const { panelUser } = require("../services/audited-write");
const { prepareMutation, commitMutation } = require("../services/audit-transaction");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");
async function validateQuestions(conn, tenant, perguntas, before) {
  const ids = new Set(JSON.parse(before?.perguntas ?? "[]").map((row) => row[0]));
  for (const q of perguntas) {
    if (q.id != null && !ids.delete(q.id))
      throw Object.assign(Error("Pergunta duplicada ou não vinculada à pesquisa."), {
        status: 400,
      });
  }
  const audio = [...new Set(perguntas.map((q) => q.audio.trim()))];
  const [rows] = await conn.query(
    "SELECT audio_identifier FROM audios WHERE tenant_id=? AND tipo='normal' AND audio_identifier IN (?) FOR UPDATE",
    [tenant, audio],
  );
  const available = new Set(rows.map((row) => row.audio_identifier));
  if (audio.some((id) => !available.has(id)))
    throw Object.assign(Error("Áudio não encontrado para este cliente."), { status: 400 });
}

function expectQuestions(mutation, perguntas) {
  mutation.context.expectedQuestions = JSON.stringify(
    perguntas
      .map((q) => [q.id, Number(q.ordem), q.audio.trim(), Number(q.max_digit)])
      .sort((a, b) => a[1] - b[1]),
  );
}

function validatePesquisaBody(body) {
  const { nome_pesquisa, quantidade_op, perguntas } = body || {};
  if (!nome_pesquisa || String(nome_pesquisa).trim() === "") return "nome_pesquisa obrigatório";
  const qtd = Number(quantidade_op);
  if (!Number.isInteger(qtd) || qtd < 1)
    return "quantidade_op deve ser um número inteiro maior que zero";
  if (qtd > 1000) return "Máximo de 1000 perguntas";
  if (!Array.isArray(perguntas) || perguntas.length === 0) return "perguntas obrigatórias";
  if (perguntas.length !== qtd) {
    return `quantidade_op (${qtd}) não bate com o número de perguntas enviadas (${perguntas.length})`;
  }
  const ordens = new Set();
  for (const p of perguntas) {
    if (typeof p?.audio !== "string" || !p.audio.trim() || p.audio.trim().length > 100)
      return "toda pergunta precisa de um áudio";
    const md = Number(p.max_digit);
    if (!Number.isInteger(md) || md < 1)
      return "max_digit deve ser um número inteiro maior que zero";
    const ord = Number(p.ordem);
    if (!Number.isInteger(ord) || ord < 1) return "ordem deve ser um número inteiro maior que zero";
    if (ordens.has(ord)) return `ordem ${ord} está repetida entre as perguntas`;
    ordens.add(ord);
  }
  return null;
}

router.get("/pesquisa-satisfacao", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  try {
    const [rows] = await pool.query(
      `SELECT id, tenant_id, nome_pesquisa, quantidade_op, ativo
         FROM pesquisa_satisfacao WHERE tenant_id = ? ORDER BY nome_pesquisa`,
      [tenant],
    );
    const pesquisas = rows.map((r) => ({ ...r, ativo: !!r.ativo }));
    for (const p of pesquisas) {
      const [perguntas] = await pool.query(
        `SELECT id, ordem, audio, max_digit FROM pesquisa_perguntas
          WHERE id_pesquisa = ? ORDER BY ordem`,
        [p.id],
      );
      p.perguntas = perguntas;
    }
    res.json({ pesquisas });
  } catch (e) {
    res.status(e.status || 500).json({ error: String(e.message || e) });
  }
});

router.post("/pesquisa-satisfacao", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const err = validatePesquisaBody(req.body);
  if (err) return res.status(400).json({ error: err });
  const { nome_pesquisa, quantidade_op, perguntas, ativo = true } = req.body;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await validateQuestions(conn, tenant, perguntas);
    const [r] = await conn.query(
      `INSERT INTO pesquisa_satisfacao (tenant_id, nome_pesquisa, quantidade_op, ativo)
       VALUES (?, ?, ?, ?)`,
      [tenant, String(nome_pesquisa).trim(), Number(quantidade_op), ativo ? 1 : 0],
    );
    const pesquisaId = r.insertId;
    for (const p of perguntas) {
      const [insert] = await conn.query(
        `INSERT INTO pesquisa_perguntas (id_pesquisa, ordem, audio, max_digit)
         VALUES (?, ?, ?, ?)`,
        [pesquisaId, Number(p.ordem), String(p.audio).trim(), Number(p.max_digit)],
      );
      p.id = insert.insertId;
    }
    const mutation = await prepareMutation(conn, req, "surveys.create", pesquisaId, {
      operation: "create",
    });
    expectQuestions(mutation, perguntas);
    await commitMutation(conn, req, res, mutation);
    res.json({ ok: true, id: pesquisaId });
  } catch (e) {
    await conn.rollback();
    res.status(e.status || 500).json({ error: String(e.message || e) });
  } finally {
    conn.release();
  }
});

router.put("/pesquisa-satisfacao/:id", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const id = Number(req.params.id);
  const err = validatePesquisaBody(req.body);
  if (err) return res.status(400).json({ error: err });
  const { nome_pesquisa, quantidade_op, perguntas, ativo = true } = req.body;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "surveys.update", id);
    await validateQuestions(conn, tenant, perguntas, mutation.before);
    await conn.query(
      `UPDATE pesquisa_satisfacao SET nome_pesquisa = ?, quantidade_op = ?, ativo = ?
        WHERE id = ? AND tenant_id = ?`,
      [String(nome_pesquisa).trim(), Number(quantidade_op), ativo ? 1 : 0, id, tenant],
    );

    const idsEnviados = perguntas.map((p) => p.id).filter(Boolean);

    if (idsEnviados.length > 0) {
      await conn.query(`DELETE FROM pesquisa_perguntas WHERE id_pesquisa = ? AND id NOT IN (?)`, [
        id,
        idsEnviados,
      ]);
    } else {
      // Se não enviou nenhum ID válido, limpa tudo desse id_pesquisa
      await conn.query(`DELETE FROM pesquisa_perguntas WHERE id_pesquisa = ?`, [id]);
    }

    for (const p of perguntas) {
      if (p.id) {
        // Se já tem ID, faz um UPDATE (preserva estatísticas e chaves estrangeiras)
        await conn.query(
          `UPDATE pesquisa_perguntas
             SET ordem = ?, audio = ?, max_digit = ?
           WHERE id = ? AND id_pesquisa = ?`,
          [Number(p.ordem), String(p.audio).trim(), Number(p.max_digit), p.id, id],
        );
      } else {
        // Se veio sem ID (pergunta nova adicionada no front), faz um INSERT
        const [insert] = await conn.query(
          `INSERT INTO pesquisa_perguntas (id_pesquisa, ordem, audio, max_digit)
           VALUES (?, ?, ?, ?)`,
          [id, Number(p.ordem), String(p.audio).trim(), Number(p.max_digit)],
        );
        p.id = insert.insertId;
      }
    }

    expectQuestions(mutation, perguntas);
    await commitMutation(conn, req, res, mutation);
    res.json({ ok: true });
  } catch (e) {
    await conn.rollback();
    res.status(e.status || 500).json({ error: String(e.message || e) });
  } finally {
    conn.release();
  }
});

router.delete("/pesquisa-satisfacao/:id", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const id = Number(req.params.id);
  const conn = await pool.getConnection();
  let committed = false;
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "surveys.delete", id, {
      operation: "delete",
    });
    await conn.query(`DELETE FROM pesquisa_perguntas WHERE id_pesquisa = ?`, [id]);
    await conn.query(`DELETE FROM pesquisa_satisfacao WHERE id = ? AND tenant_id = ?`, [
      id,
      tenant,
    ]);
    await commitMutation(conn, req, res, mutation);
    committed = true;
    res.json({ ok: true });
  } catch (e) {
    res.status(e.status || 500).json({ error: String(e.message || e) });
  } finally {
    if (!committed) await conn.rollback();
    conn.release();
  }
});

module.exports = router;
