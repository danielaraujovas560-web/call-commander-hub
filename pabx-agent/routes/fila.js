const { panelUser } = require("../services/audited-write");
const { prepareMutation, commitMutation } = require("../services/audit-transaction");
const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const { randomBytes } = require("crypto");
const { amiQueueReloadParameters } = require("../utils/ami-commands");
const slugName = require("../utils/slug");
const { amiCommand, queueAdd, queueRemove, queuePenalty, queueRefresh } = require("../ami");
const { restoreQueueMembers } = require("../utils/queue-restore");

async function ensureMoh(conn, tenant) {
  const [rows] = await conn.query(
    `SELECT 1 FROM musiconhold WHERE tenant_id = ? AND name = 'musiconhold-default' LIMIT 1`,
    [tenant],
  );
  if (!rows.length) {
    await conn.query(
      `INSERT INTO musiconhold (tenant_id, name, mode, directory) VALUES (?, 'musiconhold-default', 'files', 'default')`,
      [tenant],
    );
  }
}

const QUEUE_STRATEGIES = ["ringall", "rrmemory", "leastrecent", "fewestcalls", "random"];
const TRANSBORDO_TIPOS = ["ramal", "fila", "externo", "integracao"];

function parseTransbordo(entradaRaw, destinoRaw) {
  if (entradaRaw === undefined && destinoRaw === undefined) {
    return { provided: false, entrada: null, destino: null };
  }

  const raw = String(entradaRaw || "")
    .trim()
    .toLowerCase();
  if (!raw) {
    return { provided: true, entrada: null, destino: null };
  }

  const entrada = raw === "integração" ? "integracao" : raw;
  if (!TRANSBORDO_TIPOS.includes(entrada)) {
    throw new Error("Tipo de transbordo inválido.");
  }

  const destino = String(destinoRaw || "").trim();
  if (!destino) {
    throw new Error("Destino do transbordo é obrigatório quando o transbordo está ativo.");
  }

  return { provided: true, entrada, destino };
}

router.get("/filas", async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  try {
    const [rows] = await pool.query(
      `SELECT f.name, f.display_name, f.fila_timeout, f.description, f.gravacao,
              f.pesquisa, f.pesquisa_id, f.ativo,
              f.transbordo_entrada, f.transbordo_destino,
              q.strategy, q.timeout, q.ringinuse, q.retry, q.maxlen, q.musiconhold,
              (SELECT COUNT(*) FROM filas_agentes fa
                 WHERE fa.tenant_id = f.tenant_id AND fa.queue = f.name) AS membros
         FROM filas f
         LEFT JOIN queues q ON q.tenant_id = f.tenant_id AND q.name = f.name
        WHERE f.tenant_id = ?
        ORDER BY f.created_at ASC`,
      [String(tenant)],
    );
    res.json({
      filas: rows.map((r) => ({
        ...r,
        gravacao: !!r.gravacao,
        ativo: !!r.ativo,
        pesquisa: !!r.pesquisa,
      })),
    });
  } catch (e) {
    res
      .status(e.status || 500)
      .json({ error: e.status ? e.message : "Falha ao processar a fila." });
  }
});

router.post("/filas", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const {
    display_name,
    description,
    musiconhold,
    strategy = "ringall",
    timeout = 15,
    retry = 5,
    ringinuse = "no",
    fila_timeout,
    gravacao = false,
    ativo = true,
    pesquisa = false,
    pesquisa_id,
    transbordo_entrada,
    transbordo_destino,
  } = req.body || {};
  if (!display_name) {
    return res.status(400).json({ error: "display_name obrigatório" });
  }
  if (!QUEUE_STRATEGIES.includes(strategy)) {
    return res.status(400).json({ error: "Estratégia inválida" });
  }

  let transbordo;
  try {
    transbordo = parseTransbordo(transbordo_entrada, transbordo_destino);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const slug = slugName(display_name);
  const name = `q${tenant}-${slug}`;
  const pesquisaInt = pesquisa ? 1 : 0;
  const pesquisaIdVal = pesquisaInt && pesquisa_id ? Number(pesquisa_id) : null;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [dupF] = await conn.query(
      `SELECT 1 FROM filas WHERE tenant_id = ? AND name = ? LIMIT 1`,
      [String(tenant), name],
    );
    if (dupF.length) {
      await conn.rollback();
      return res.status(409).json({ error: "Já existe uma fila com esse nome neste tenant." });
    }

    if (transbordo.entrada === "fila" && transbordo.destino === name) {
      await conn.rollback();
      return res.status(400).json({ error: "Uma fila não pode transbordar para ela mesma." });
    }

    await ensureMoh(conn, tenant);

    await conn.query(
      `INSERT INTO filas (
         tenant_id, name, display_name, fila_timeout, description, gravacao, ativo,
         pesquisa, pesquisa_id, transbordo_entrada, transbordo_destino
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(tenant),
        name,
        display_name,
        fila_timeout || null,
        description || null,
        gravacao ? 1 : 0,
        ativo ? 1 : 0,
        pesquisaInt,
        pesquisaIdVal,
        transbordo.entrada,
        transbordo.destino,
      ],
    );

    await conn.query(
      `INSERT INTO queues (tenant_id, name, musiconhold, strategy, timeout, retry, ringinuse)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        String(tenant),
        name,
        musiconhold,
        strategy,
        Number(timeout) || 0,
        Number(retry),
        ringinuse ?? "no",
      ],
    );

    const mutation = await prepareMutation(conn, req, "queues.create", name, {
      operation: "create",
    });
    await commitMutation(conn, req, res, mutation);
    await amiQueueReloadParameters(name);
    res.json({ ok: true, name });
  } catch (e) {
    await conn.rollback();
    res
      .status(e.status || 500)
      .json({ error: e.status ? e.message : "Falha ao processar a fila." });
  } finally {
    conn.release();
  }
});

router.put("/filas/:name", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const name = req.params.name;
  const {
    display_name,
    description,
    musiconhold,
    strategy,
    timeout,
    fila_timeout,
    retry,
    ringinuse,
    gravacao,
    ativo,
    pesquisa,
    pesquisa_id,
    transbordo_entrada,
    transbordo_destino,
  } = req.body || {};
  if (strategy !== undefined && !QUEUE_STRATEGIES.includes(strategy)) {
    return res.status(400).json({ error: "Estratégia inválida" });
  }

  let transbordo;
  try {
    transbordo = parseTransbordo(transbordo_entrada, transbordo_destino);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "queues.update", name, {
      operation: "update",
    });
    const [rows] = await conn.query(`SELECT * FROM filas WHERE name = ? AND tenant_id = ?`, [
      name,
      String(tenant),
    ]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: "Fila não encontrada" });
    }
    const f = rows[0];
    const oldName = f.name;
    const newDisplay = display_name ?? f.display_name;
    const newSlug = slugName(newDisplay);
    const newName = `q${tenant}-${newSlug}`;
    const nameChanged = newName !== oldName;

    if (nameChanged) {
      const [dupF] = await conn.query(
        `SELECT 1 FROM filas WHERE tenant_id = ? AND name = ? LIMIT 1`,
        [String(tenant), newName],
      );
      if (dupF.length) {
        await conn.rollback();
        return res.status(409).json({ error: "Já existe uma fila com esse nome neste tenant." });
      }
    }

    const finalTransbordoEntrada = transbordo.provided ? transbordo.entrada : f.transbordo_entrada;
    const finalTransbordoDestino = transbordo.provided ? transbordo.destino : f.transbordo_destino;

    if (finalTransbordoEntrada === "fila" && finalTransbordoDestino === newName) {
      await conn.rollback();
      return res.status(400).json({ error: "Uma fila não pode transbordar para ela mesma." });
    }

    let pesquisaIntUpdate = f.pesquisa;
    let pesquisaIdUpdate = f.pesquisa_id;
    if (pesquisa !== undefined) {
      pesquisaIntUpdate = pesquisa ? 1 : 0;
      pesquisaIdUpdate = pesquisaIntUpdate && pesquisa_id ? Number(pesquisa_id) : null;
    } else if (pesquisa_id !== undefined) {
      pesquisaIdUpdate = pesquisa_id || null;
    }

    await conn.query(
      `UPDATE filas SET display_name = ?, fila_timeout = ?, description = ?, gravacao = ?, ativo = ?, name = ?,
                        pesquisa = ?, pesquisa_id = ?, transbordo_entrada = ?, transbordo_destino = ?
        WHERE name = ? AND tenant_id = ?`,
      [
        newDisplay,
        fila_timeout !== undefined ? Number(fila_timeout) : f.fila_timeout,
        description ?? f.description,
        gravacao === undefined ? f.gravacao : gravacao ? 1 : 0,
        ativo === undefined ? f.ativo : ativo ? 1 : 0,
        newName,
        pesquisaIntUpdate,
        pesquisaIdUpdate,
        finalTransbordoEntrada,
        finalTransbordoDestino,
        oldName,
        String(tenant),
      ],
    );

    if (nameChanged) {
      await conn.query(`UPDATE queues SET name = ? WHERE tenant_id = ? AND name = ?`, [
        newName,
        String(tenant),
        oldName,
      ]);
      await conn.query(`UPDATE filas_agentes SET queue = ? WHERE tenant_id = ? AND queue = ?`, [
        newName,
        tenant,
        oldName,
      ]);
      await conn.query(
        `UPDATE filas SET transbordo_destino = ?
          WHERE tenant_id = ? AND transbordo_entrada = 'fila' AND transbordo_destino = ?`,
        [newName, String(tenant), oldName],
      );
    }

    if (strategy !== undefined || timeout !== undefined) {
      const sets = [];
      const vals = [];
      if (musiconhold !== undefined) {
        sets.push("musiconhold = ?");
        vals.push(musiconhold);
      }
      if (strategy !== undefined) {
        sets.push("strategy = ?");
        vals.push(strategy);
      }
      if (timeout !== undefined) {
        sets.push("timeout = ?");
        vals.push(Number(timeout) || 0);
      }
      if (retry !== undefined) {
        sets.push("retry = ?");
        vals.push(Number(retry) || 0);
      }
      if (ringinuse !== undefined) {
        sets.push("ringinuse = ?");
        vals.push(ringinuse);
      }
      await conn.query(`UPDATE queues SET ${sets.join(", ")} WHERE tenant_id = ? AND name = ?`, [
        ...vals,
        String(tenant),
        newName,
      ]);
    }

    await commitMutation(conn, req, res, mutation, { newId: newName });

    if (nameChanged) {
      await amiQueueReloadParameters(oldName);
      await amiQueueReloadParameters(newName);
    } else {
      await amiQueueReloadParameters(newName);
    }

    res.json({ ok: true, name: newName });
  } catch (e) {
    await conn.rollback();
    res.status(e.status || 500).json({ error: String(e.message || e) });
  } finally {
    conn.release();
  }
});

router.delete("/filas/:name", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;
  const name = req.params.name;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const mutation = await prepareMutation(conn, req, "queues.delete", name, {
      operation: "delete",
    });
    const [rows] = await conn.query(`SELECT * FROM filas WHERE name = ? AND tenant_id = ?`, [
      name,
      String(tenant),
    ]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: "Fila não encontrada" });
    }
    const f = rows[0];
    const [rows1] = await conn.query(
      `SELECT tipo_destino, destino FROM roteamento WHERE destino = ? AND tenant_id = ?`,
      [name, String(tenant)],
    );
    if (rows1.length > 0) {
      await conn.rollback();
      return res.status(409).json({ error: "Fila selecionada em roteamento" });
    }
    const [rows2] = await conn.query(
      `SELECT regra_identifier FROM regra_horario WHERE (acao_dentro = 'FILA' AND destino_dentro = ? AND tenant_id = ?) OR (acao_fora = 'FILA' AND destino_fora = ? AND tenant_id = ?)`,
      [name, String(tenant), name, String(tenant)],
    );
    if (rows2.length > 0) {
      await conn.rollback();
      return res.status(409).json({ error: "Fila selecionada em regra de horário" });
    }
    const [rows3] = await conn.query(
      `SELECT name FROM filas WHERE tenant_id = ? AND transbordo_entrada = 'fila' AND transbordo_destino = ?`,
      [String(tenant), name],
    );
    if (rows3.length > 0) {
      await conn.rollback();
      return res.status(409).json({ error: "Fila selecionada como transbordo em outra fila" });
    }

    const [agentes] = await conn.query(
      `SELECT interface FROM filas_agentes WHERE tenant_id = ? AND queue = ?`,
      [String(tenant), name],
    );
    await conn.query(`DELETE FROM filas WHERE name = ? AND tenant_id = ?`, [name, String(tenant)]);

    await commitMutation(conn, req, res, mutation, { newId: name });
    let applicationPending = false;
    for (const a of agentes) {
      try {
        await amiCommand(`queue remove member ${a.interface} from ${f.name}`);
      } catch (e) {
        applicationPending = true;
        console.error(
          `[ami] remover agente ${a.interface} da fila ${f.name} falhou:`,
          e.message || e,
        );
      }
    }

    await amiQueueReloadParameters(name);
    res.json({ ok: true, applicationPending });
  } catch (e) {
    await conn.rollback();
    res.status(e.status || 500).json({ error: String(e.message || e) });
  } finally {
    conn.release();
  }
});

router.put("/filas/:name/ativo", panelUser, async (req, res) => {
  const tenant = req.tenantId;
  if (!tenant) return;

  const name = req.params.name;
  const { ativo } = req.body || {};

  if (typeof ativo !== "boolean") {
    return res.status(400).json({
      error: "O campo ativo deve ser booleano.",
    });
  }

  try {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const mutation = await prepareMutation(conn, req, "queues.active", name, {
        specAction: "queues.update",
      });
      await conn.query("UPDATE filas SET ativo=? WHERE name=? AND tenant_id=?", [
        ativo ? 1 : 0,
        name,
        String(tenant),
      ]);
      await commitMutation(conn, req, res, mutation);
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }

    try {
      if (ativo) await restoreQueueMembers(name);
      else await queueRefresh(name);
    } catch {
      return res.json({ ok: true, applicationPending: true });
    }

    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({
      error: String(e.message || e),
    });
  }
});

module.exports = router;
