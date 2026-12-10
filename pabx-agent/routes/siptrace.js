const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const { requireAdmin } = require("../middleware/admin");

// Scope the guard: this router is mounted at the application root.
router.use("/siptrace", requireAdmin);
const { hepEmitter } = require("../services/hep-collector");

function extrairPartesSip(rawSip = "") {
  const firstLine = rawSip.split(/\r?\n/)[0] || "";
  const reqMatch = firstLine.match(/^[A-Z]+\s+sips?:([^@;\s>]+)/i);

  // Aceita "From:" ou "f:", com ou sem aspas e com ou sem < >
  const fromMatch = rawSip.match(
    /^(?:From|f):\s*(?:"([^"]*)"|([^<\r\n;]*?))?\s*<?sips?:([^@>;\s\r\n]+)/im,
  );
  const toMatch = rawSip.match(
    /^(?:To|t):\s*(?:"([^"]*)"|([^<\r\n;]*?))?\s*<?sips?:([^@>;\s\r\n]+)/im,
  );

  const callerName = (fromMatch?.[1] || fromMatch?.[2] || "").trim();
  const callerNum = (fromMatch?.[3] || "").trim();
  const calleeNum = (reqMatch?.[1] || toMatch?.[3] || "").trim();

  return {
    caller: callerName && callerName !== callerNum ? `${callerNum} (${callerName})` : callerNum,
    callee: calleeNum,
  };
}

router.get("/siptrace/config", (_req, res) => {
  res.json({ hepPort: Number(process.env.HEP_PORT || 9060) });
});

router.get("/siptrace/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const onPacket = (pkt) => {
    res.write(`data: ${JSON.stringify(pkt)}\n\n`);
  };

  hepEmitter.on("packet", onPacket);
  const keepAlive = setInterval(() => res.write(": ping\n\n"), 20000);

  req.on("close", () => {
    clearInterval(keepAlive);
    hepEmitter.off("packet", onPacket);
  });
});

// Lista diálogos agrupados por linkedid com extração de origem/destino e busca por número
router.all("/siptrace/calls", async (req, res) => {
  const q = String(req.body?.q ?? req.query?.q ?? "").trim();
  const conn = await pool.getConnection();
  try {
    await conn.query("SET SESSION group_concat_max_len = 65535");

    let rows;
    if (q) {
      const like = `%${q}%`;
      [rows] = await conn.query(
        `
        SELECT
          COALESCE(linkedid, call_id) AS call_id,
          COUNT(DISTINCT call_id) AS pernas,
          MIN(ts_usec) AS inicio_usec,
          MAX(ts_usec) AS fim_usec,
          COUNT(*) AS pacotes,
          COALESCE(
            SUBSTRING_INDEX(GROUP_CONCAT(IF(method NOT REGEXP '^[0-9]{3}', method, NULL) ORDER BY ts_usec ASC, id ASC SEPARATOR ','), ',', 1),
            SUBSTRING_INDEX(GROUP_CONCAT(method ORDER BY ts_usec ASC, id ASC SEPARATOR ','), ',', 1)
          ) AS metodo_inicial,
          SUBSTRING_INDEX(GROUP_CONCAT(method ORDER BY ts_usec DESC, id DESC SEPARATOR ','), ',', 1) AS ultimo_status,
          SUBSTRING_INDEX(GROUP_CONCAT(CONCAT(src_ip, ':', src_port) ORDER BY ts_usec ASC, id ASC SEPARATOR ','), ',', 1) AS origem,
          SUBSTRING_INDEX(GROUP_CONCAT(CONCAT(dst_ip, ':', dst_port) ORDER BY ts_usec DESC, id DESC SEPARATOR ','), ',', 1) AS destino,
          COALESCE(MIN(IF(method NOT REGEXP '^[0-9]{3}', id, NULL)), MIN(id)) AS first_id
        FROM sip_traces
        WHERE COALESCE(linkedid, call_id) IN (
          SELECT DISTINCT COALESCE(linkedid, call_id)
          FROM sip_traces
          WHERE raw_sip LIKE ?
             OR call_id LIKE ?
             OR linkedid LIKE ?
             OR src_ip LIKE ?
             OR dst_ip LIKE ?
        )
        GROUP BY COALESCE(linkedid, call_id)
        ORDER BY inicio_usec DESC
        LIMIT 200
        `,
        [like, like, like, like, like],
      );
    } else {
      [rows] = await conn.query(`
        SELECT * FROM (
          (
            SELECT
              COALESCE(linkedid, call_id) AS call_id,
              COUNT(DISTINCT call_id) AS pernas,
              MIN(ts_usec) AS inicio_usec,
              MAX(ts_usec) AS fim_usec,
              COUNT(*) AS pacotes,
              COALESCE(
                SUBSTRING_INDEX(GROUP_CONCAT(IF(method NOT REGEXP '^[0-9]{3}', method, NULL) ORDER BY ts_usec ASC, id ASC SEPARATOR ','), ',', 1),
                SUBSTRING_INDEX(GROUP_CONCAT(method ORDER BY ts_usec ASC, id ASC SEPARATOR ','), ',', 1)
              ) AS metodo_inicial,
              SUBSTRING_INDEX(GROUP_CONCAT(method ORDER BY ts_usec DESC, id DESC SEPARATOR ','), ',', 1) AS ultimo_status,
              SUBSTRING_INDEX(GROUP_CONCAT(CONCAT(src_ip, ':', src_port) ORDER BY ts_usec ASC, id ASC SEPARATOR ','), ',', 1) AS origem,
              SUBSTRING_INDEX(GROUP_CONCAT(CONCAT(dst_ip, ':', dst_port) ORDER BY ts_usec DESC, id DESC SEPARATOR ','), ',', 1) AS destino,
              COALESCE(MIN(IF(method NOT REGEXP '^[0-9]{3}', id, NULL)), MIN(id)) AS first_id
            FROM sip_traces
            GROUP BY COALESCE(linkedid, call_id)
            HAVING metodo_inicial != 'OPTIONS'
            ORDER BY inicio_usec DESC
            LIMIT 200
          )
          UNION ALL
          (
            SELECT
              COALESCE(linkedid, call_id) AS call_id,
              COUNT(DISTINCT call_id) AS pernas,
              MIN(ts_usec) AS inicio_usec,
              MAX(ts_usec) AS fim_usec,
              COUNT(*) AS pacotes,
              'OPTIONS' AS metodo_inicial,
              SUBSTRING_INDEX(GROUP_CONCAT(method ORDER BY ts_usec DESC, id DESC SEPARATOR ','), ',', 1) AS ultimo_status,
              SUBSTRING_INDEX(GROUP_CONCAT(CONCAT(src_ip, ':', src_port) ORDER BY ts_usec ASC, id ASC SEPARATOR ','), ',', 1) AS origem,
              SUBSTRING_INDEX(GROUP_CONCAT(CONCAT(dst_ip, ':', dst_port) ORDER BY ts_usec DESC, id DESC SEPARATOR ','), ',', 1) AS destino,
              COALESCE(MIN(IF(method NOT REGEXP '^[0-9]{3}', id, NULL)), MIN(id)) AS first_id
            FROM sip_traces
            WHERE method IN ('OPTIONS', '200 OK')
            GROUP BY COALESCE(linkedid, call_id)
            HAVING SUM(method = 'OPTIONS') > 0
            ORDER BY inicio_usec DESC
            LIMIT 40
          )
        ) AS unidos
        ORDER BY inicio_usec DESC
      `);
    }

    const firstIds = rows.map((r) => r.first_id).filter(Boolean);
    const rawMap = new Map();
    if (firstIds.length > 0) {
      const [firstPkts] = await conn.query(`SELECT id, raw_sip FROM sip_traces WHERE id IN (?)`, [
        firstIds,
      ]);
      for (const p of firstPkts) {
        rawMap.set(p.id, extrairPartesSip(p.raw_sip));
      }
    }

    const calls = rows.map(({ first_id, ...rest }) => {
      const parsed = rawMap.get(first_id) || { caller: "", callee: "" };
      return {
        ...rest,
        caller: parsed.caller,
        callee: parsed.callee,
      };
    });

    res.json({ calls });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  } finally {
    conn.release();
  }
});

// Retorna todas as pernas vinculadas ao linkedid ou call_id
router.get("/siptrace/calls/:callId", async (req, res) => {
  try {
    const id = req.params.callId;
    const [rows] = await pool.query(
      `SELECT id, call_id, linkedid, ts_usec, src_ip, src_port, dst_ip, dst_port, method, raw_sip
       FROM sip_traces
       WHERE linkedid = ? OR call_id = ?
       ORDER BY ts_usec ASC, id ASC`,
      [id, id],
    );
    res.json({ packets: rows });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

module.exports = router;
