const express = require('express');
const crypto = require('crypto');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const env = require('./config/env');
const errorHandler = require('./middleware/errorHandler');

const authRoutes = require('./routes/auth.routes');
const employeeRoutes = require('./routes/employees.routes');
const teamRoutes = require('./routes/teams.routes');
const projectRoutes = require('./routes/projects.routes');
const taskRoutes = require('./routes/tasks.routes');
const timerRoutes = require('./routes/timers.routes');
const leaveRoutes = require('./routes/leaves.routes');
const attendanceRoutes = require('./routes/attendance.routes');
const regularizationRoutes = require('./routes/regularizations.routes');
const policyRoutes = require('./routes/policies.routes');
const sampleDataRoutes = require('./routes/sampleData.routes');
const reportRoutes = require('./routes/reports.routes');
const auditRoutes = require('./routes/audit.routes');
const organizationRoutes = require('./routes/organization.routes');

const app = express();

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  credentials: true,
  origin(origin, callback) {
    if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
    return callback(null, false);
  },
}));
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  req.id = req.get('x-request-id')?.slice(0, 120) || crypto.randomUUID();
  res.set('X-Request-Id', req.id);
  next();
});
app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));

app.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'hrms-backend', timestamp: new Date().toISOString() });
});

app.get('/health/ready', async (_req, res) => {
  try {
    await require('./config/db').query('SELECT 1');
    res.json({ status: 'ready' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/timers', timerRoutes);
app.use('/api/leaves', leaveRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/regularizations', regularizationRoutes);
app.use('/api/policies', policyRoutes);
app.use('/api/sample-data', sampleDataRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/organization', organizationRoutes);

app.use(errorHandler);

const server = app.listen(env.port, () => {
  console.log(`HRMS Backend running on http://localhost:${env.port}`);
});

server.requestTimeout = 30_000;
server.headersTimeout = 35_000;

async function shutdown(signal) {
  console.log(`${signal} received; closing HTTP server`);
  server.close(async () => {
    try {
      await require('./config/db').pool.end();
      process.exit(0);
    } catch (err) {
      console.error('Database shutdown failed');
      process.exit(1);
    }
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
