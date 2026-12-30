function scopeForUser(user, userExpression, firstParam = 1) {
  if (user.role === 'OWNER' || user.role === 'HR') {
    return { sql: 'TRUE', params: [] };
  }

  if (user.role === 'MANAGER' || user.role === 'JUNIOR_MANAGER') {
    return {
      sql: `${userExpression} IN (
        WITH RECURSIVE report_tree(id) AS (
          SELECT id FROM users WHERE id = $${firstParam} AND is_active = TRUE
          UNION
          SELECT child.id FROM users child
          JOIN report_tree parent ON child.manager_id = parent.id
          WHERE child.is_active = TRUE
        ) SELECT id FROM report_tree
      )`,
      params: [user.id],
    };
  }

  if (user.role === 'TEAM_LEADER') {
    return {
      sql: `(${userExpression} = $${firstParam} OR ${userExpression} IN (
        SELECT member.id FROM users member
        WHERE member.is_active = TRUE
          AND member.team_id IN (SELECT id FROM teams WHERE leader_id = $${firstParam})
      ))`,
      params: [user.id],
    };
  }

  return { sql: `${userExpression} = $${firstParam}`, params: [user.id] };
}

async function validateManagerAssignment(client, employeeId, managerId) {
  if (managerId == null) return;
  if (Number(managerId) === Number(employeeId)) {
    const error = new Error('An employee cannot report to themselves');
    error.status = 409;
    throw error;
  }

  const manager = await client.query('SELECT id, is_active FROM users WHERE id = $1', [managerId]);
  if (!manager.rows[0] || !manager.rows[0].is_active) {
    const error = new Error('Reporting manager must be an active employee');
    error.status = 400;
    throw error;
  }

  const descendant = await client.query(`
    WITH RECURSIVE report_tree(id) AS (
      SELECT id FROM users WHERE manager_id = $1
      UNION
      SELECT child.id FROM users child
      JOIN report_tree parent ON child.manager_id = parent.id
    )
    SELECT 1 FROM report_tree WHERE id = $2 LIMIT 1
  `, [employeeId, managerId]);
  if (descendant.rows.length) {
    const error = new Error('Reporting line would create a hierarchy cycle');
    error.status = 409;
    throw error;
  }
}

async function canAccessUser(client, user, targetId) {
  if (user.role === 'OWNER' || user.role === 'HR') return true;
  if (user.role === 'EMPLOYEE') return Number(user.id) === Number(targetId);
  if (user.role === 'TEAM_LEADER') {
    const result = await client.query(`
      SELECT 1 FROM users target
      WHERE target.id = $1 AND target.is_active = TRUE
        AND (target.id = $2 OR target.team_id IN (SELECT id FROM teams WHERE leader_id = $2))
    `, [targetId, user.id]);
    return result.rows.length > 0;
  }
  const result = await client.query(`
    WITH RECURSIVE report_tree(id) AS (
      SELECT id FROM users WHERE id = $1 AND is_active = TRUE
      UNION
      SELECT child.id FROM users child
      JOIN report_tree parent ON child.manager_id = parent.id
      WHERE child.is_active = TRUE
    ) SELECT 1 FROM report_tree WHERE id = $2 LIMIT 1
  `, [user.id, targetId]);
  return result.rows.length > 0;
}

module.exports = { scopeForUser, validateManagerAssignment, canAccessUser };
