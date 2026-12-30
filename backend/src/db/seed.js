const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');

const TEAM_DEFS = [
  {
    name: 'Core Engineering',
    description: 'Platform architecture, APIs, and core product delivery',
    department: 'Engineering',
    leader: { code: 'EMP-002', name: 'Alex Rivera', email: 'tl@company.com', designation: 'Engineering Lead' },
    members: [
      { code: 'EMP-003', name: 'Samira Patel', email: 'emp@company.com', designation: 'Software Developer' },
      { code: 'EMP-004', name: 'Rohan Mehta', email: 'rohan.mehta@company.com', designation: 'Senior Software Engineer' },
      { code: 'EMP-005', name: 'Ananya Iyer', email: 'ananya.iyer@company.com', designation: 'Senior Backend Engineer' },
      { code: 'EMP-006', name: 'Kabir Sharma', email: 'kabir.sharma@company.com', designation: 'Frontend Developer' },
      { code: 'EMP-007', name: 'Neha Verma', email: 'neha.verma@company.com', designation: 'DevOps Engineer' },
      { code: 'EMP-008', name: 'Arjun Nair', email: 'arjun.nair@company.com', designation: 'Software Engineer' },
      { code: 'EMP-009', name: 'Diya Kulkarni', email: 'diya.kulkarni@company.com', designation: 'Engineering Intern' },
      { code: 'EMP-010', name: 'Vikram Joshi', email: 'vikram.joshi@company.com', designation: 'Engineering Intern' },
    ],
  },
  {
    name: 'Product & QA',
    description: 'UI/UX design, manual & automated quality assurance',
    department: 'Product',
    leader: { code: 'EMP-011', name: 'Priya Menon', email: 'tl.product@company.com', designation: 'QA & Product Lead' },
    members: [
      { code: 'EMP-012', name: 'Siddharth Rao', email: 'siddharth.rao@company.com', designation: 'Senior QA Engineer' },
      { code: 'EMP-013', name: 'Meera Krishnan', email: 'meera.krishnan@company.com', designation: 'Senior UI/UX Designer' },
      { code: 'EMP-014', name: 'Aditya Kapoor', email: 'aditya.kapoor@company.com', designation: 'QA Automation Engineer' },
      { code: 'EMP-015', name: 'Tanvi Deshmukh', email: 'tanvi.deshmukh@company.com', designation: 'Product Designer' },
      { code: 'EMP-016', name: 'Karan Malhotra', email: 'karan.malhotra@company.com', designation: 'QA Analyst' },
      { code: 'EMP-017', name: 'Ishita Banerjee', email: 'ishita.banerjee@company.com', designation: 'QA Analyst' },
      { code: 'EMP-018', name: 'Devansh Gupta', email: 'devansh.gupta@company.com', designation: 'Product Design Intern' },
      { code: 'EMP-019', name: 'Riya Chatterjee', email: 'riya.chatterjee@company.com', designation: 'QA Intern' },
    ],
  },
  {
    name: 'Operations & Support',
    description: 'Client onboarding, technical support, and internal IT operations',
    department: 'Operations',
    leader: { code: 'EMP-020', name: 'Marcus Chen', email: 'tl.ops@company.com', designation: 'Operations Lead' },
    members: [
      { code: 'EMP-021', name: 'Pooja Bhatia', email: 'pooja.bhatia@company.com', designation: 'Senior Support Specialist' },
      { code: 'EMP-022', name: 'Nikhil Soni', email: 'nikhil.soni@company.com', designation: 'Senior Systems Admin' },
      { code: 'EMP-023', name: 'Shreya Das', email: 'shreya.das@company.com', designation: 'Client Onboarding Specialist' },
      { code: 'EMP-024', name: 'Harshvardhan Roy', email: 'harsh.roy@company.com', designation: 'Technical Support Engineer' },
      { code: 'EMP-025', name: 'Zoya Khan', email: 'zoya.khan@company.com', designation: 'Customer Success Associate' },
      { code: 'EMP-026', name: 'Manav Tiwari', email: 'manav.tiwari@company.com', designation: 'IT Support Associate' },
      { code: 'EMP-027', name: 'Sneha Pillai', email: 'sneha.pillai@company.com', designation: 'Operations Intern' },
      { code: 'EMP-028', name: 'Omkar Pawar', email: 'omkar.pawar@company.com', designation: 'Support Intern' },
    ],
  },
];

async function upsertUser(u, passwordHash, role, department, teamId = null) {
  const res = await pool.query(
    `INSERT INTO users (employee_code, name, email, password_hash, role, designation, department, team_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (email) DO UPDATE
       SET name = EXCLUDED.name,
           designation = EXCLUDED.designation,
           department = EXCLUDED.department,
           team_id = COALESCE(EXCLUDED.team_id, users.team_id)
     RETURNING id`,
    [u.code, u.name, u.email, passwordHash, role, u.designation, department, teamId]
  );
  return res.rows[0].id;
}

async function seed() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Demo seeding is disabled in production. Use the secure admin bootstrap process.');
  }

  const passwordHash = await bcrypt.hash('Password@123', 10);

  // 1. Owner & HR Admin
  await upsertUser(
    { code: 'EMP-000', name: 'Company Owner', email: 'owner@company.com', designation: 'Founder & CEO' },
    passwordHash,
    'OWNER',
    'Executive',
    null
  );

  await upsertUser(
    { code: 'EMP-001', name: 'HR Admin', email: 'hr@company.com', designation: 'HR Manager' },
    passwordHash,
    'HR',
    'Human Resources',
    null
  );

  const allTeamContexts = [];

  // 2. Teams, Team Leaders, and Employees (Senior, Mid, Intern)
  for (const teamDef of TEAM_DEFS) {
    const leaderId = await upsertUser(teamDef.leader, passwordHash, 'TEAM_LEADER', teamDef.department, null);

    const teamRes = await pool.query(
      `INSERT INTO teams (name, description, leader_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (name) DO UPDATE
         SET description = EXCLUDED.description,
             leader_id = EXCLUDED.leader_id
       RETURNING id`,
      [teamDef.name, teamDef.description, leaderId]
    );
    const teamId = teamRes.rows[0].id;

    await pool.query(`UPDATE users SET team_id = $1 WHERE id = $2`, [teamId, leaderId]);

    const projRes = await pool.query(
      `INSERT INTO projects (name, description, team_id, created_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (name, team_id) DO UPDATE SET description = EXCLUDED.description
       RETURNING id`,
      [`${teamDef.name} Initiative`, `${teamDef.name} active deliverables`, teamId, leaderId]
    );
    const projectId = projRes.rows[0].id;

    const memberIds = [];
    for (const member of teamDef.members) {
      const mId = await upsertUser(member, passwordHash, 'EMPLOYEE', teamDef.department, teamId);
      memberIds.push({ id: mId, ...member });
    }

    allTeamContexts.push({ teamId, projectId, leaderId, teamDef, memberIds });
  }

  // 3. Seed realistic tasks & time_logs if fewer than 5 tasks exist
  const taskCountRes = await pool.query(`SELECT COUNT(*)::int AS count FROM tasks`);
  if (taskCountRes.rows[0].count < 5) {
    for (const ctx of allTeamContexts) {
      for (let i = 0; i < ctx.memberIds.length; i++) {
        const m = ctx.memberIds[i];

        // Pending task
        await pool.query(
          `INSERT INTO tasks (title, description, assigned_to, assigned_by, team_id, project_id, target_minutes, priority, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING')`,
          [
            `${ctx.teamDef.name}: Sprint Deliverable #${i + 1}`,
            `Assigned to ${m.name} (${m.designation})`,
            m.id,
            ctx.leaderId,
            ctx.teamId,
            ctx.projectId,
            i % 3 === 0 ? 90 : 60,
            i % 2 === 0 ? 'HIGH' : 'MEDIUM',
          ]
        );

        // Completed task (alternate WITHIN_TIME vs EXCEEDED so dashboards look realistic)
        if (i < 5) {
          const targetMins = 60;
          const actualSecs = i % 2 === 0 ? 45 * 60 : 78 * 60;
          const compRes = await pool.query(
            `INSERT INTO tasks (title, description, assigned_to, assigned_by, team_id, project_id, target_minutes, priority, status, completed_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'MEDIUM', 'COMPLETED', NOW() - INTERVAL '1 day')
             RETURNING id`,
            [
              `${ctx.teamDef.name}: Completed Review #${i + 1}`,
              `Completed milestone by ${m.name}`,
              m.id,
              ctx.leaderId,
              ctx.teamId,
              ctx.projectId,
              targetMins,
            ]
          );
          await pool.query(
            `INSERT INTO time_logs (task_id, user_id, started_at, last_heartbeat, ended_at, duration_seconds)
             VALUES ($1, $2, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day' + ($3 * INTERVAL '1 second'), $3)`,
            [compRes.rows[0].id, m.id, actualSecs]
          );
        }
      }
    }
  }

  // 4. Seed realistic leave requests if none exist
  const leaveCountRes = await pool.query(`SELECT COUNT(*)::int AS count FROM leaves`);
  if (leaveCountRes.rows[0].count === 0) {
    const sampleStatuses = ['PENDING', 'APPROVED', 'REJECTED'];
    const sampleTypes = ['CASUAL', 'SICK', 'EARNED'];
    for (let tIdx = 0; tIdx < allTeamContexts.length; tIdx++) {
      const ctx = allTeamContexts[tIdx];
      for (let mIdx = 0; mIdx < 3; mIdx++) {
        const member = ctx.memberIds[mIdx];
        const status = sampleStatuses[(tIdx + mIdx) % sampleStatuses.length];
        await pool.query(
          `INSERT INTO leaves (user_id, leave_type, start_date, end_date, reason, status, reviewed_by)
           VALUES ($1, $2, CURRENT_DATE + $3::int, CURRENT_DATE + $4::int, $5, $6, $7)`,
          [
            member.id,
            sampleTypes[mIdx % sampleTypes.length],
            mIdx + 1,
            mIdx + 2,
            `Scheduled ${sampleTypes[mIdx % sampleTypes.length].toLowerCase()} leave`,
            status,
            status === 'PENDING' ? null : ctx.leaderId,
          ]
        );
      }
    }
  }

  console.log('Seed completed! 29 users across 3 teams (password: Password@123):');
  console.log('  Owner:           owner@company.com');
  console.log('  HR:              hr@company.com');
  console.log('  TL Engineering:  tl@company.com');
  console.log('  TL Product/QA:   tl.product@company.com');
  console.log('  TL Operations:   tl.ops@company.com');
  console.log('  Sample Employee: emp@company.com');
}

if (require.main === module) {
  seed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}

module.exports = seed;
