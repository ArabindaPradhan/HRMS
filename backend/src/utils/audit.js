async function recordAudit(client, req, event) {
  const {
    action,
    entityType,
    entityId = null,
    before = null,
    after = null,
    reason = null,
  } = event;

  await client.query(
    `INSERT INTO audit_events
       (actor_id, action, entity_type, entity_id, before_data, after_data, reason, request_id)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)`,
    [
      req.user?.id || null,
      action,
      entityType,
      entityId === null ? null : String(entityId),
      before === null ? null : JSON.stringify(before),
      after === null ? null : JSON.stringify(after),
      reason,
      req.id || null,
    ]
  );
}

module.exports = { recordAudit };
