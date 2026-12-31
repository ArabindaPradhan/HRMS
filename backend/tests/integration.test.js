const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error('Set TEST_DATABASE_URL to a dedicated disposable database ending in _test');
const testDatabase = new URL(testDatabaseUrl).pathname.replace(/^\//, '');
if (!testDatabase.endsWith('_test')) throw new Error('Refusing to run: TEST_DATABASE_URL database name must end in _test');
process.env.DATABASE_URL = testDatabaseUrl;

const { pool } = require('../src/config/db');

const BASE_URL = 'http://127.0.0.1:5055';

async function req(method, pathUrl, token, body) {
  const res = await fetch(`${BASE_URL}${pathUrl}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function waitForServer(server, getOutput) {
  for (let i = 0; i < 20; i++) {
    if (server.exitCode !== null) {
      throw new Error(`Test server exited (${server.exitCode}): ${getOutput()}`);
    }
    try {
      const r = await fetch(`${BASE_URL}/`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Test server failed to start: ${getOutput()}`);
}

async function runTests() {
  const server = spawn(process.execPath, ['src/index.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: '5055' },
    stdio: 'pipe',
  });
  let serverOutput = '';
  server.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
  server.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });
  const getOutput = () => serverOutput.trim().slice(-3000) || 'No child process output';

  const createdUserIds = [];
  const createdTeamIds = [];
  const createdTaskIds = [];

  try {
    await waitForServer(server, getOutput);
    console.log('Test server up on port 5055.');

    // 1. Health check on '/'
    const health = await req('GET', '/');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.data.status, 'ok');
    console.log('PASS: GET / health check');

    // 2. Login seeded Owner, HR & TL1
    const ownerLogin = await req('POST', '/api/auth/login', null, {
      email: 'owner@company.com',
      password: 'Password@123',
    });
    assert.strictEqual(ownerLogin.status, 200);
    const ownerToken = ownerLogin.data.accessToken;

    const hrLogin = await req('POST', '/api/auth/login', null, {
      email: 'hr@company.com',
      password: 'Password@123',
    });
    assert.strictEqual(hrLogin.status, 200);
    const hrToken = hrLogin.data.accessToken;

    const tl1Login = await req('POST', '/api/auth/login', null, {
      email: 'tl@company.com',
      password: 'Password@123',
    });
    assert.strictEqual(tl1Login.status, 200);
    const tl1Token = tl1Login.data.accessToken;

    // HR CANNOT grant same or higher roles (HR / OWNER), nor edit own role
    const hrElevatedAttempt = await req('POST', '/api/employees', hrToken, {
      name: 'Blocked HR',
      email: 'blocked.hr@company.com',
      password: 'Password@123',
      role: 'HR',
    });
    assert.strictEqual(hrElevatedAttempt.status, 403);

    const hrSelfRoleAttempt = await req('PATCH', `/api/employees/${hrLogin.data.user.id}`, hrToken, {
      role: 'OWNER',
    });
    assert.strictEqual(hrSelfRoleAttempt.status, 403);

    // 3. HR creates TL2 (lower-level role), Owner creates Team Beta, HR creates EmpB
    const tl2Res = await req('POST', '/api/employees', hrToken, {
      name: 'Test TL Two',
      email: 'tl2.test@company.com',
      password: 'Password@123',
      role: 'TEAM_LEADER',
    });
    assert.strictEqual(tl2Res.status, 201);
    const tl2Id = tl2Res.data.employee.id;
    createdUserIds.push(tl2Id);

    // Organization hierarchy endpoint returns active users without private fields
    const orgRes = await req('GET', '/api/organization/hierarchy', hrToken);
    assert.strictEqual(orgRes.status, 200);
    assert.ok(Array.isArray(orgRes.data.hierarchy));
    assert.ok(orgRes.data.people.every((p) => p.email === undefined && p.password_hash === undefined));

    const teamBetaRes = await req('POST', '/api/teams', hrToken, {
      name: 'Test Team Beta',
      leader_id: tl2Id,
    });
    assert.strictEqual(teamBetaRes.status, 201);
    const teamBetaId = teamBetaRes.data.team.id;
    createdTeamIds.push(teamBetaId);

    const empBRes = await req('POST', '/api/employees', hrToken, {
      name: 'Test Emp B',
      email: 'empb.test@company.com',
      password: 'Password@123',
      role: 'EMPLOYEE',
      team_id: teamBetaId,
    });
    assert.strictEqual(empBRes.status, 201);
    const empBId = empBRes.data.employee.id;
    createdUserIds.push(empBId);

    const tl2Login = await req('POST', '/api/auth/login', null, {
      email: 'tl2.test@company.com',
      password: 'Password@123',
    });
    const tl2Token = tl2Login.data.accessToken;

    const empBLogin = await req('POST', '/api/auth/login', null, {
      email: 'empb.test@company.com',
      password: 'Password@123',
    });
    const empBToken = empBLogin.data.accessToken;
    console.log('PASS: Multi-TL & Multi-Employee setup');

    // Team leaders must not move employees between teams.
    const tl1TeamId = tl1Login.data.user.team_id;
    const crossTeamMove = await req('POST', `/api/teams/${tl1TeamId}/members`, tl1Token, { user_id: empBId });
    assert.strictEqual(crossTeamMove.status, 409);

    // 4. Cross-team isolation checks
    const empListForbidden = await req('GET', '/api/employees', empBToken);
    assert.strictEqual(empListForbidden.status, 403);

    // TL2 creates tasks for EmpB
    const t1Res = await req('POST', '/api/tasks', tl2Token, {
      title: 'Beta Task 1',
      assigned_to: empBId,
      target_minutes: 30,
    });
    assert.strictEqual(t1Res.status, 201);
    const task1Id = t1Res.data.task.id;

    const t2Res = await req('POST', '/api/tasks', tl2Token, {
      title: 'Beta Task 2',
      assigned_to: empBId,
      target_minutes: 45,
    });
    assert.strictEqual(t2Res.status, 201);
    const task2Id = t2Res.data.task.id;

    const alphaEmployees = await req('GET', '/api/employees', tl1Token);
    const alphaEmployee = alphaEmployees.data.employees.find((employee) => employee.role === 'EMPLOYEE');
    assert.ok(alphaEmployee, 'Seed database needs an employee in the first team');
    const alphaTaskRes = await req('POST', '/api/tasks', tl1Token, {
      title: 'Alpha Task',
      assigned_to: alphaEmployee.id,
      target_minutes: 30,
    });
    assert.strictEqual(alphaTaskRes.status, 201);
    createdTaskIds.push(alphaTaskRes.data.task.id);
    const crossReassign = await req('PATCH', `/api/tasks/${alphaTaskRes.data.task.id}`, tl1Token, { assigned_to: empBId });
    assert.strictEqual(crossReassign.status, 403);

    // TL1 CANNOT edit or delete TL2's task
    const crossEdit = await req('PATCH', `/api/tasks/${task1Id}`, tl1Token, { target_minutes: 99 });
    assert.strictEqual(crossEdit.status, 403);

    const crossDelete = await req('DELETE', `/api/tasks/${task1Id}`, tl1Token);
    assert.strictEqual(crossDelete.status, 403);

    // TL1 CANNOT assign a task to EmpB (Team Beta)
    const crossAssign = await req('POST', '/api/tasks', tl1Token, {
      title: 'Illegal Cross-Team Task',
      assigned_to: empBId,
      target_minutes: 20,
    });
    assert.strictEqual(crossAssign.status, 403);
    console.log('PASS: Cross-team TL isolation');

    // 5. Desktop / Timer permission checks
    // HR ?mine=true should NOT return EmpB's tasks
    const hrMine = await req('GET', '/api/tasks?mine=true', hrToken);
    assert.strictEqual(hrMine.status, 200);
    assert.strictEqual(hrMine.data.tasks.length, 0);

    // HR and TL2 CANNOT start EmpB's timer
    const hrStart = await req('POST', '/api/timers/start', hrToken, { task_id: task1Id });
    assert.strictEqual(hrStart.status, 403);
    const tl2Start = await req('POST', '/api/timers/start', tl2Token, { task_id: task1Id });
    assert.strictEqual(tl2Start.status, 403);

    // EmpB starts task 1 -> auto check-in happens
    const empStart1 = await req('POST', '/api/timers/start', empBToken, { task_id: task1Id });
    assert.strictEqual(empStart1.status, 201);
    const timer1Id = empStart1.data.timer.id;

    // TL2 CANNOT complete task 1 while a timer is actively running on it
    const activeTaskComplete = await req('PATCH', `/api/tasks/${task1Id}`, tl2Token, { status: 'COMPLETED' });
    assert.strictEqual(activeTaskComplete.status, 409);

    // EmpB CANNOT start task 2 while task 1 is running
    const empStartConflict = await req('POST', '/api/timers/start', empBToken, { task_id: task2Id });
    assert.strictEqual(empStartConflict.status, 409);

    // EmpB stops & completes task 1
    const empStop1 = await req('POST', '/api/timers/stop', empBToken, {
      time_log_id: timer1Id,
      mark_completed: true,
    });
    assert.strictEqual(empStop1.status, 200);
    assert.strictEqual(empStop1.data.taskSummary.time_status, 'WITHIN_TIME');

    // EmpB CANNOT restart completed task 1
    const restartCompleted = await req('POST', '/api/timers/start', empBToken, { task_id: task1Id });
    assert.strictEqual(restartCompleted.status, 400);

    // Attendance should have exactly 1 DESKTOP_AUTO record for EmpB today
    const attRes = await req('GET', '/api/attendance', empBToken);
    assert.strictEqual(attRes.data.attendance.length, 1);
    assert.strictEqual(attRes.data.attendance[0].source, 'DESKTOP_AUTO');

    const archived = await req('DELETE', `/api/tasks/${alphaTaskRes.data.task.id}`, tl1Token);
    assert.strictEqual(archived.status, 200);
    const alphaTaskList = await req('GET', '/api/tasks', tl1Token);
    assert.ok(alphaTaskList.data.tasks.every((task) => task.id !== alphaTaskRes.data.task.id));
    console.log('PASS: Timer permissions, single-timer lock, and 1st-task auto check-in');

    // 6. Leave self-approval & cross-team leave isolation
    const tl2Leave = await req('POST', '/api/leaves', tl2Token, {
      leave_type: 'CASUAL',
      start_date: '2026-12-29',
      end_date: '2026-12-29',
      reason: 'Personal errand',
    });
    assert.strictEqual(tl2Leave.status, 201);
    const selfApprove = await req('PATCH', `/api/leaves/${tl2Leave.data.leave.id}`, tl2Token, {
      status: 'APPROVED',
    });
    assert.strictEqual(selfApprove.status, 403);

    const empBLeave = await req('POST', '/api/leaves', empBToken, {
      leave_type: 'SICK',
      start_date: '2026-12-30',
      end_date: '2026-12-30',
      reason: 'Fever',
    });
    assert.strictEqual(empBLeave.status, 201);

    const invalidLeave = await req('POST', '/api/leaves', empBToken, {
      leave_type: 'SICK', start_date: '2026-12-31', end_date: '2026-12-30', reason: 'Invalid date range',
    });
    assert.strictEqual(invalidLeave.status, 400);

    // TL1 CANNOT approve EmpB's leave
    const crossLeave = await req('PATCH', `/api/leaves/${empBLeave.data.leave.id}`, tl1Token, {
      status: 'APPROVED',
    });
    assert.strictEqual(crossLeave.status, 403);

    // TL2 CAN approve EmpB's leave
    const tl2Approve = await req('PATCH', `/api/leaves/${empBLeave.data.leave.id}`, tl2Token, {
      status: 'APPROVED',
    });
    assert.strictEqual(tl2Approve.status, 200);
    console.log('PASS: Leave self-approval block & cross-team leave isolation');

    // 7. Reports summary role scoping
    const empSummary = await req('GET', '/api/reports/summary', empBToken);
    assert.strictEqual(empSummary.status, 200);
    assert.strictEqual(empSummary.data.summary.total_employees, 1);
    console.log('PASS: Role-scoped reports summary');

    // 8. Desktop-to-Web single-use SSO handoff
    const handoffRes = await req('POST', '/api/auth/desktop-handoff', empBToken);
    assert.strictEqual(handoffRes.status, 200);
    assert.ok(handoffRes.data.code);

    const exchangeRes = await req('POST', '/api/auth/exchange-handoff', null, { code: handoffRes.data.code });
    assert.strictEqual(exchangeRes.status, 200);
    assert.strictEqual(exchangeRes.data.user.email, 'empb.test@company.com');
    assert.ok(exchangeRes.data.accessToken);

    const replayRes = await req('POST', '/api/auth/exchange-handoff', null, { code: handoffRes.data.code });
    assert.strictEqual(replayRes.status, 401);
    console.log('PASS: Desktop-to-Web single-use SSO handoff');

    // 9. Owner-only isolated sample data load & remove (preserves manual entries)
    const hrSampleForbidden = await req('POST', '/api/sample-data/load', hrToken);
    assert.strictEqual(hrSampleForbidden.status, 403);

    const loadSample = await req('POST', '/api/sample-data/load', ownerToken);
    assert.strictEqual(loadSample.status, 201);
    assert.strictEqual(loadSample.data.loaded, true);

    const manualEmpRes = await req('POST', '/api/employees', ownerToken, {
      name: 'Manual Preserved Emp',
      email: 'manual.preserved@company.com',
      password: 'Password@123',
      role: 'EMPLOYEE',
    });
    assert.strictEqual(manualEmpRes.status, 201);
    createdUserIds.push(manualEmpRes.data.employee.id);

    const removeSample = await req('DELETE', '/api/sample-data', ownerToken);
    assert.strictEqual(removeSample.status, 200);
    assert.strictEqual(removeSample.data.loaded, false);

    const checkStatus = await req('GET', '/api/sample-data/status', ownerToken);
    assert.strictEqual(checkStatus.data.loaded, false);

    const checkManual = await req('GET', '/api/employees?limit=200', ownerToken);
    assert.ok(checkManual.data.employees.some((e) => e.email === 'manual.preserved@company.com'));
    console.log('PASS: Owner isolated sample data load & remove');

    console.log('\nALL INTEGRATION TESTS PASSED!');
  } finally {
    server.kill();
    try {
      if (createdUserIds.length > 0) {
        await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]);
      }
      if (createdTaskIds.length > 0) {
        await pool.query(`DELETE FROM tasks WHERE id = ANY($1::int[])`, [createdTaskIds]);
      }
      if (createdTeamIds.length > 0) {
        await pool.query(`DELETE FROM teams WHERE id = ANY($1::int[])`, [createdTeamIds]);
      }
    } catch {
      // Append-only audit_events prevent deleting test actors; disposable _test DB is dropped after run.
    }
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
