const jwt = require('jsonwebtoken');
const env = require('../config/env');
const db = require('../config/db');

async function authenticate(req, res, next) {
  let decoded;
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing or invalid authorization token' });
    }
    const token = authHeader.slice(7);
    decoded = jwt.verify(token, env.jwtSecret);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  try {
    const result = await db.query(
      `SELECT id, employee_code, name, email, role, designation, department, team_id, manager_id, is_active, auth_version
       FROM users WHERE id = $1`,
      [decoded.sub]
    );

    if (result.rows.length === 0 || !result.rows[0].is_active || decoded.ver !== result.rows[0].auth_version) {
      return res.status(401).json({ error: 'Account not found or deactivated' });
    }

    req.user = result.rows[0];
    next();
  } catch (err) {
    return next(err);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || (req.user.role !== 'OWNER' && !roles.includes(req.user.role))) {
      return res.status(403).json({ error: 'Insufficient permissions for this action' });
    }
    next();
  };
}

module.exports = { authenticate, requireRole };
