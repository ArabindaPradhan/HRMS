const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const db = require('../config/db');
const env = require('../config/env');
const { authenticate } = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');
const { recordAudit } = require('../utils/audit');

const router = express.Router();
const dummyPasswordHash = bcrypt.hashSync('not-a-real-account-password', 12);

const passwordSchema = z.string().min(12).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, {
  message: 'Password must be at most 72 UTF-8 bytes',
});

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function signAccessToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, ver: user.auth_version || 0 }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

async function issueRefreshToken(userId) {
  await db.query(
    `DELETE FROM refresh_tokens
     WHERE expires_at < NOW() OR revoked_at < NOW() - INTERVAL '30 days'`
  );
  const rawToken = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + env.refreshTokenDays * 24 * 60 * 60 * 1000);

  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, tokenHash, expiresAt]
  );

  return rawToken;
}

function cookieRefreshToken(req) {
  const entry = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith('hrms_refresh='));
  return entry ? decodeURIComponent(entry.slice('hrms_refresh='.length)) : null;
}

function hasRefreshCookie(req) {
  return /(?:^|;)\s*hrms_refresh=/.test(req.headers.cookie || '');
}

function requireAllowedCookieOrigin(req, res) {
  if (!hasRefreshCookie(req)) return true;
  const origin = req.get('origin');
  if (origin && env.corsOrigins.includes(origin)) return true;
  res.status(403).json({ error: 'Request origin is not allowed for cookie authentication' });
  return false;
}

function setRefreshCookie(res, token, maxAgeSeconds) {
  const isProd = env.nodeEnv === 'production';
  const attrs = isProd ? '; Secure; SameSite=None' : '; SameSite=Lax';
  res.append('Set-Cookie', `hrms_refresh=${encodeURIComponent(token)}; Path=/api/auth; Max-Age=${maxAgeSeconds}; HttpOnly${attrs}`);
}

function clearRefreshCookie(res) {
  setRefreshCookie(res, '', 0);
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, {
    message: 'Password must be at most 72 UTF-8 bytes',
  }),
  client_type: z.enum(['web', 'desktop']).default('web'),
});

router.post('/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: 'Too many login attempts. Try again later.' }), async (req, res, next) => {
  try {
    const { email, password, client_type } = loginSchema.parse(req.body);
    const result = await db.query(
      `SELECT u.*, t.name AS team_name
       FROM users u
       LEFT JOIN teams t ON u.team_id = t.id
       WHERE LOWER(u.email) = LOWER($1)`,
      [email.trim()]
    );

    if (result.rows.length === 0) {
      await bcrypt.compare(password, dummyPasswordHash);
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = result.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid || !user.is_active) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const accessToken = signAccessToken(user);
    const refreshToken = await issueRefreshToken(user.id);

    const { password_hash: _, ...safeUser } = user;
    if (client_type === 'web') {
      setRefreshCookie(res, refreshToken, env.refreshTokenDays * 24 * 60 * 60);
      return res.json({ token: accessToken, accessToken, user: safeUser });
    }
    res.json({ token: accessToken, accessToken, refreshToken, user: safeUser });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  if (!requireAllowedCookieOrigin(req, res)) return;
  let client;
  try {
    client = await db.pool.connect();
    const parsed = z.object({ refreshToken: z.string().min(10).optional(), client_type: z.enum(['web', 'desktop']).default('web') }).parse(req.body || {});
    const refreshToken = parsed.client_type === 'desktop' ? parsed.refreshToken : cookieRefreshToken(req);
    if (!refreshToken) return res.status(401).json({ error: 'Refresh token required' });
    const tokenHash = hashToken(refreshToken);

    await client.query('BEGIN');
    const result = await client.query(
      `SELECT rt.id AS rt_id, rt.user_id, rt.expires_at, rt.revoked_at,
              u.id, u.employee_code, u.name, u.email, u.role, u.designation, u.department, u.team_id, u.is_active, u.auth_version,
              t.name AS team_name
       FROM refresh_tokens rt
       JOIN users u ON rt.user_id = u.id
       LEFT JOIN teams t ON u.team_id = t.id
       WHERE rt.token_hash = $1
       FOR UPDATE OF rt`,
      [tokenHash]
    );

    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Invalid refresh token' });
    }

    const row = result.rows[0];
    if (row.revoked_at || new Date(row.expires_at) <= new Date() || !row.is_active) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Refresh token expired or revoked' });
    }

    // Rotate refresh token: revoke old one, issue new pair
    await client.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [row.rt_id]);
    const newAccessToken = signAccessToken(row);
    const newRefreshToken = crypto.randomBytes(48).toString('hex');
    await client.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
      [row.user_id, hashToken(newRefreshToken), new Date(Date.now() + env.refreshTokenDays * 24 * 60 * 60 * 1000)]
    );
    await client.query(
      `DELETE FROM refresh_tokens
       WHERE expires_at < NOW() OR revoked_at < NOW() - INTERVAL '30 days'`
    );

    const safeUser = {
      id: row.id,
      employee_code: row.employee_code,
      name: row.name,
      email: row.email,
      role: row.role,
      designation: row.designation,
      department: row.department,
      team_id: row.team_id,
      is_active: row.is_active,
      auth_version: row.auth_version,
      team_name: row.team_name,
    };

    await client.query('COMMIT');
    if (parsed.client_type === 'web') {
      setRefreshCookie(res, newRefreshToken, env.refreshTokenDays * 24 * 60 * 60);
      return res.json({ token: newAccessToken, accessToken: newAccessToken, user: safeUser });
    }
    res.json({ token: newAccessToken, accessToken: newAccessToken, refreshToken: newRefreshToken, user: safeUser });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

router.post('/logout', async (req, res, next) => {
  if (!requireAllowedCookieOrigin(req, res)) return;
  try {
    const refreshToken = req.body?.refreshToken || cookieRefreshToken(req);
    if (refreshToken) {
      await db.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
        [hashToken(refreshToken)]
      );
    }
    clearRefreshCookie(res);
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const result = await db.query(
      `SELECT u.id, u.employee_code, u.name, u.email, u.role, u.designation, u.department, u.team_id, u.is_active, t.name AS team_name
       FROM users u
       LEFT JOIN teams t ON u.team_id = t.id
       WHERE u.id = $1`,
      [req.user.id]
    );
    res.json({ user: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});

router.post('/change-password', authenticate, async (req, res, next) => {
  let client;
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    client = await db.pool.connect();
    await client.query('BEGIN');
    const result = await client.query(`SELECT password_hash FROM users WHERE id = $1 FOR UPDATE`, [req.user.id]);
    const valid = await bcrypt.compare(currentPassword, result.rows[0].password_hash);
    if (!valid) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    if (newPassword === currentPassword) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'New password must differ from the current password' });
    }
    const newHash = await bcrypt.hash(newPassword, 12);
    const updated = await client.query(`UPDATE users SET password_hash = $1, auth_version = auth_version + 1, updated_at = NOW() WHERE id = $2 RETURNING id, auth_version`, [
      newHash,
      req.user.id,
    ]);
    // Revoke existing refresh tokens on password change
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
      [req.user.id]
    );
    await recordAudit(client, req, {
      action: 'account.password_changed',
      entityType: 'user',
      entityId: updated.rows[0].id,
      after: { auth_version: updated.rows[0].auth_version },
    });
    await client.query('COMMIT');
    res.json({ message: 'Password updated successfully' });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client?.release();
  }
});

// Issue a 60-second single-use handoff code for opening the Web Portal from Electron
router.post('/desktop-handoff', authenticate, async (req, res, next) => {
  try {
    await db.query(
      `DELETE FROM desktop_handoffs
       WHERE expires_at < NOW() OR used_at < NOW() - INTERVAL '30 days'`
    );
    const rawCode = crypto.randomBytes(32).toString('hex');
    const codeHash = hashToken(rawCode);
    const expiresAt = new Date(Date.now() + 60 * 1000);

    await db.query(
      `INSERT INTO desktop_handoffs (user_id, code_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [req.user.id, codeHash, expiresAt]
    );

    res.json({ code: rawCode, expiresAt: expiresAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

// Exchange a 60-second single-use handoff code for a Web HttpOnly refresh cookie + access token
router.post(
  '/exchange-handoff',
  rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: 'Too many SSO exchange attempts.' }),
  async (req, res, next) => {
    try {
      const { code } = z.object({ code: z.string().min(20) }).parse(req.body || {});
      const codeHash = hashToken(code);

      const handoffRes = await db.query(
        `UPDATE desktop_handoffs
         SET used_at = NOW()
         WHERE code_hash = $1 AND used_at IS NULL AND expires_at > NOW()
         RETURNING user_id`,
        [codeHash]
      );

      if (handoffRes.rows.length === 0) {
        return res.status(401).json({ error: 'Invalid, expired, or already used handoff code' });
      }

      const userId = handoffRes.rows[0].user_id;
      const userRes = await db.query(
        `SELECT u.id, u.employee_code, u.name, u.email, u.role, u.designation, u.department, u.team_id, u.is_active, u.auth_version,
                t.name AS team_name
         FROM users u
         LEFT JOIN teams t ON u.team_id = t.id
         WHERE u.id = $1`,
        [userId]
      );

      if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
        return res.status(401).json({ error: 'Account not found or deactivated' });
      }

      const user = userRes.rows[0];
      const accessToken = signAccessToken(user);
      const refreshToken = await issueRefreshToken(user.id);
      setRefreshCookie(res, refreshToken, env.refreshTokenDays * 24 * 60 * 60);

      res.json({ token: accessToken, accessToken, user });
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
