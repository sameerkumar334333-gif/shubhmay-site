const config = require('./config');

/**
 * @returns {boolean} true if authorized
 */
function requireAdmin(req, res) {
  const secret = config.adminSecret;
  if (!secret) {
    res.status(503).json({ ok: false, error: 'Set ADMIN_SECRET in .env to use admin APIs' });
    return false;
  }
  const sent =
    req.get('x-admin-secret') ||
    (req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (sent !== secret) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return false;
  }
  return true;
}

module.exports = { requireAdmin };
