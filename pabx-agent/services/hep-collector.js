const dgram = require("dgram");
const { EventEmitter } = require("events");
const pool = require("../config/db");

const hepEmitter = new EventEmitter();
hepEmitter.setMaxListeners(100);

// Mapa em memória: call_id -> linkedid (expira entradas antigas periodicamente)
const callIdToLinkedId = new Map();

async function vincularCallIdLinkedId(rawCallId, rawLinkedId) {
  const callId = String(Array.isArray(rawCallId) ? rawCallId[0] : rawCallId || "").trim();
  const linkedId = String(Array.isArray(rawLinkedId) ? rawLinkedId[0] : rawLinkedId || "").trim();
  if (!callId || !linkedId) return;
  callIdToLinkedId.set(callId, linkedId);
  for (const item of batch) {
    if (item.call_id === callId) item.linkedid = linkedId;
  }
  if (callIdToLinkedId.size > 5000) {
    const firstKey = callIdToLinkedId.keys().next().value;
    callIdToLinkedId.delete(firstKey);
  }
  const syncDb = async () => {
    try {
      await pool.query(
        `UPDATE sip_traces SET linkedid = ? WHERE call_id = ? AND (linkedid IS NULL OR linkedid != ?)`,
        [linkedId, callId, linkedId],
      );
    } catch (e) {
      console.error("[HEP Link Error]:", e.message);
    }
  };

  await syncDb();
  setTimeout(syncDb, 650);
}

function parseHep3(buf) {
  if (buf.length < 6 || buf.toString("ascii", 0, 4) !== "HEP3") return null;
  const totalLen = buf.readUInt16BE(4);
  if (buf.length < totalLen) return null;

  let offset = 6;
  const pkt = {
    src_ip: "",
    dst_ip: "",
    src_port: 0,
    dst_port: 0,
    ts_sec: 0,
    ts_usec: 0,
    raw_sip: "",
  };

  while (offset + 6 <= totalLen) {
    const vendor = buf.readUInt16BE(offset);
    const type = buf.readUInt16BE(offset + 2);
    const len = buf.readUInt16BE(offset + 4);
    if (len < 6 || offset + len > totalLen) break;

    const data = buf.subarray(offset + 6, offset + len);
    if (vendor === 0x0000) {
      if (type === 0x0003 && data.length === 4) pkt.src_ip = [...data].join(".");
      else if (type === 0x0004 && data.length === 4) pkt.dst_ip = [...data].join(".");
      else if (type === 0x0007 && data.length === 2) pkt.src_port = data.readUInt16BE(0);
      else if (type === 0x0008 && data.length === 2) pkt.dst_port = data.readUInt16BE(0);
      else if (type === 0x0009 && data.length === 4) pkt.ts_sec = data.readUInt32BE(0);
      else if (type === 0x000a && data.length === 4) pkt.ts_usec = data.readUInt32BE(0);
      else if (type === 0x000f) pkt.raw_sip = data.toString("utf8");
    }
    offset += len;
  }

  if (!pkt.raw_sip) return null;

  const firstLine = pkt.raw_sip.split(/\r?\n/)[0] || "";
  const method = firstLine.startsWith("SIP/2.0")
    ? firstLine.replace("SIP/2.0 ", "").trim()
    : firstLine.split(" ")[0] || "UNKNOWN";

  const callIdMatch = pkt.raw_sip.match(/^(?:Call-ID|i):\s*(.+)$/im);
  const call_id = callIdMatch ? callIdMatch[1].trim() : "sem-call-id";
  const fullUsec = BigInt(pkt.ts_sec) * 1000000n + BigInt(pkt.ts_usec);

  return {
    call_id,
    linkedid: callIdToLinkedId.get(call_id) || null,
    ts_usec: fullUsec.toString(),
    src_ip: pkt.src_ip,
    src_port: pkt.src_port,
    dst_ip: pkt.dst_ip,
    dst_port: pkt.dst_port,
    method: method.slice(0, 32),
    raw_sip: pkt.raw_sip,
  };
}

let batch = [];
let started = false;

function startHepCollector(port = 9060) {
  if (started) return;
  started = true;

  setInterval(async () => {
    if (!batch.length) return;
    const toInsert = batch.splice(0, batch.length);
    try {
      const values = toInsert.map((p) => [
        p.call_id,
        callIdToLinkedId.get(p.call_id) || p.linkedid || null,
        p.ts_usec,
        p.src_ip,
        p.src_port,
        p.dst_ip,
        p.dst_port,
        p.method,
        p.raw_sip,
      ]);
      await pool.query(
        `INSERT INTO sip_traces (call_id, linkedid, ts_usec, src_ip, src_port, dst_ip, dst_port, method, raw_sip) VALUES ?`,
        [values],
      );
    } catch (e) {
      console.error("[HEP DB Error]:", e.message);
    }
  }, 500);

  const udp = dgram.createSocket("udp4");
  udp.on("message", (msg) => {
    const parsed = parseHep3(msg);
    if (!parsed) return;
    const m = String(parsed.method || "")
      .trim()
      .toUpperCase();
    const raw = String(parsed.raw_sip || "");
    if (
      m === "OPTIONS" ||
      (/^SIP\/2\.0\s+200\b/i.test(raw) && /^CSeq:\s*\d+\s+OPTIONS\b/im.test(raw))
    )
      return;
    batch.push(parsed);
    hepEmitter.emit("packet", parsed);
  });

  udp.on("error", (err) => console.error("[HEP UDP Error]:", err.message));
  udp.bind(port, "127.0.0.1", () => {
    console.log(`[HEP] Coletor UDP ativo em 127.0.0.1:${port}`);
  });
}

module.exports = { startHepCollector, hepEmitter, vincularCallIdLinkedId };
