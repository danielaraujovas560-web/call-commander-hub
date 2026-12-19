// Rotate with one winner. A failed insert must not strand the old session.
async function issueSession(pool, ramal, hash, previous, issue) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (previous) {
      const [result] = await conn.query(
        `UPDATE ramal_sessions SET revoked_at=NOW(), last_used_at=NOW()
         WHERE id=? AND refresh_token_hash=? AND tenant_id=? AND endpoint_id=?
           AND revoked_at IS NULL AND expires_at>NOW()`,
        [previous.id, previous.hash, ramal.tenant_id, ramal.endpoint_id + "-web"],
      );
      if (result.affectedRows !== 1) {
        await conn.rollback();
        return null;
      }
    }
    const [row] = await conn.query(
      `INSERT INTO ramal_sessions (tenant_id, endpoint_id, refresh_token_hash, expires_at)
       VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 8 HOUR))`,
      [ramal.tenant_id, ramal.endpoint_id + "-web", hash],
    );
    const token = issue(ramal, String(row.insertId));
    await conn.commit();
    return token;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}
module.exports = { issueSession };
