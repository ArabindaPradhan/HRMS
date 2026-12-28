const { ZodError } = require('zod');

function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation failed',
      details: err.issues.map((e) => ({ path: e.path.join('.'), message: e.message })),
    });
  }

  if (err.code === '23505') {
    return res.status(409).json({ error: 'Duplicate record conflict' });
  }

  if (err.code === '23503') {
    return res.status(400).json({ error: 'Referenced record does not exist' });
  }

  console.error('Unhandled request error:', { message: err.message, code: err.code, stack: err.stack });
  return res.status(err.status || 500).json({ error: err.status && err.status < 500 ? err.message : 'Internal server error' });
}

module.exports = errorHandler;
