// A partial QueueStatus cannot establish absence. Only accept the requested
// queue and ActionID, and detach the logical subscriber on every exit.
function inspectMember(ami, target, timeout = 2000) {
  const actionid = "member-check-" + ami.nextActionId();
  return new Promise((resolve) => {
    let seenQueue = false,
      invalid = false,
      member = null,
      done = false;
    let unsubscribe = () => {};
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unsubscribe();
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeout);
    unsubscribe = ami.onAmiEvent((event) => {
      if ((event.actionid ?? event.ActionID) !== actionid) return;
      const name = event.event ?? event.Event;
      if (name === "QueueStatusComplete") {
        finish(seenQueue && !invalid ? { member } : null);
        return;
      }
      if ((event.queue ?? event.Queue) !== target.queue) {
        if (name === "QueueMember" || name === "QueueParams") invalid = true;
        return;
      }
      if (name === "QueueParams") seenQueue = true;
      if (name !== "QueueMember") return;
      const iface = event.interface || event.location || event.Interface || event.Location;
      if (!iface) {
        invalid = true;
        return;
      }
      if (String(iface).toLowerCase() !== target.interface.toLowerCase()) return;
      const penalty = event.penalty ?? event.Penalty;
      if (member || !/^\d+$/.test(String(penalty))) invalid = true;
      member = { penalty: Number(penalty) };
    });
    Promise.resolve()
      .then(() =>
        ami.amiAction(
          {
            action: "QueueStatus",
            queue: target.queue,
            actionid,
          },
          timeout,
        ),
      )
      .then((response) => {
        if (String(response?.response).toLowerCase() === "error") finish(null);
      })
      .catch(() => finish(null));
  });
}

async function stillCurrent(pool, target) {
  const [rows] = await pool.query(
    `SELECT a.id, a.penalty FROM filas f LEFT JOIN filas_agentes a
       ON a.tenant_id=f.tenant_id AND a.queue=f.name AND a.interface=?
     WHERE f.tenant_id=? AND f.name=?`,
    [target.interface, target.tenant, target.queue],
  );
  if (rows.length !== 1) return false;
  const [row] = rows;
  return target.remove
    ? row.id === null
    : row.id === target.id && Number(row.penalty ?? 0) === target.penalty;
}

async function reconcile(pool, ami, target) {
  // Never issue a second command from an incomplete/ambiguous snapshot.
  let action = target.operation;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!(await stillCurrent(pool, target))) return false;
    try {
      if (action === "delete") await ami.queueRemove(target);
      else if (action === "create") await ami.queueAdd(target);
      else await ami.queuePenalty(target);
    } catch {
      // A lost reply does not tell us whether the action took effect.
    }
    const status = await inspectMember(ami, target);
    if (!status) return false;
    if (target.remove ? !status.member : status.member?.penalty === target.penalty)
      return stillCurrent(pool, target);
    action = target.remove ? "delete" : status.member ? "update" : "create";
  }
  return false;
}

// Serialize local writes to one interface without holding a pool connection.
const pending = new Map();
async function synchronize(pool, ami, target) {
  const key = JSON.stringify([target.tenant, target.queue, target.interface]);
  const previous = pending.get(key) ?? Promise.resolve();
  const task = previous.then(() => reconcile(pool, ami, target)).catch(() => false);
  pending.set(key, task);
  try {
    return await task;
  } finally {
    if (pending.get(key) === task) pending.delete(key);
  }
}

module.exports = { inspectMember, synchronize };
