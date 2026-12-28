const buckets = new Map();

function rateLimit({ windowMs, max, message }) {
  return (req, res, next) => {
    const now = Date.now();
    const identity = req.path === '/login' && typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
    const key = `${req.ip || req.socket.remoteAddress}:${req.path}:${identity}`;
    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    res.set('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));
    if (bucket.count > max) {
      res.set('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    if (buckets.size > 10_000) {
      for (const [bucketKey, item] of buckets) if (now >= item.resetAt) buckets.delete(bucketKey);
    }
    next();
  };
}

module.exports = rateLimit;
