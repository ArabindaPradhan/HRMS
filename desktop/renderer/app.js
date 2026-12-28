function loadSavedUser() {
  try { return JSON.parse(localStorage.getItem('hrms_user') || 'null'); } catch { return null; }
}

localStorage.removeItem('hrms_token');
localStorage.removeItem('hrms_refresh_token');

const state = {
  apiUrl: localStorage.getItem('hrms_api_url') || 'http://localhost:5000/api',
  webUrl: localStorage.getItem('hrms_web_url') || 'http://localhost:5173',
  token: '',
  refreshToken: '',
  user: loadSavedUser(),
  tasks: [],
  activeTab: 'OPEN',
  activeTimer: null,
  tickInterval: null,
  heartbeatInterval: null,
};

const loginView = document.getElementById('login-view');
const mainView = document.getElementById('main-view');
const logoutBtn = document.getElementById('logout-btn');
const portalBtn = document.getElementById('portal-btn');
const userSubtitle = document.getElementById('user-subtitle');
const loginError = document.getElementById('login-error');

const activeCard = document.getElementById('active-timer-card');
const activeTitle = document.getElementById('active-task-title');
const targetLabel = document.getElementById('timer-target-label');
const timerClock = document.getElementById('timer-clock');
const progressFill = document.getElementById('timer-progress-fill');
const statusNote = document.getElementById('timer-status-note');
const tasksList = document.getElementById('tasks-list');

const tabOpenBtn = document.getElementById('tab-open');
const tabCompletedBtn = document.getElementById('tab-completed');

document.getElementById('api-url').value = state.apiUrl;
document.getElementById('web-url').value = state.webUrl;

async function tryRefreshToken() {
  if (!state.refreshToken) return false;
  const res = await fetch(`${state.apiUrl}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: state.refreshToken, client_type: 'desktop' }),
  });
  if (!res.ok) return false;
  const data = await res.json();
  state.token = data.accessToken;
  state.refreshToken = data.refreshToken;
  state.user = data.user;
  localStorage.setItem('hrms_user', JSON.stringify(data.user));
  await window.desktopBridge.saveCredentials({ accessToken: data.accessToken, refreshToken: data.refreshToken });
  return true;
}

async function apiFetch(path, options = {}, retried = false) {
  const res = await fetch(`${state.apiUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    const refreshed = await tryRefreshToken();
    if (refreshed) return apiFetch(path, options, true);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function formatHMS(totalSeconds) {
  const hrs = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
  const mins = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const secs = String(totalSeconds % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

function formatMins(seconds) {
  return `${Math.round((seconds || 0) / 60)}m`;
}

function stopIntervals() {
  if (state.tickInterval) clearInterval(state.tickInterval);
  if (state.heartbeatInterval) clearInterval(state.heartbeatInterval);
  state.tickInterval = null;
  state.heartbeatInterval = null;
}

function renderProfileSummary() {
  if (!state.user) return;
  document.getElementById('emp-name').textContent = state.user.name || 'Employee';
  const teamText = state.user.team_name ? `Team: ${state.user.team_name}` : 'No Team Assigned';
  const desigText = state.user.designation || state.user.role;
  document.getElementById('emp-meta').textContent = `${teamText} · ${desigText}`;
  document.getElementById('emp-code').textContent = state.user.employee_code || 'EMP';

  const openTasks = state.tasks.filter((t) => t.status !== 'COMPLETED');
  const completedTasks = state.tasks.filter((t) => t.status === 'COMPLETED');
  const withinCount = completedTasks.filter((t) => t.time_status === 'WITHIN_TIME').length;
  const exceededCount = completedTasks.filter((t) => t.time_status === 'EXCEEDED').length;

  document.getElementById('kpi-open').textContent = openTasks.length;
  document.getElementById('kpi-done').textContent = completedTasks.length;
  document.getElementById('kpi-within').textContent = withinCount;
  document.getElementById('kpi-exceeded').textContent = exceededCount;
}

function renderActiveTimer() {
  stopIntervals();
  if (!state.activeTimer) {
    activeCard.classList.add('hidden');
    window.desktopBridge?.updateTrayTooltip('HRMS Task Timer — Idle');
    return;
  }

  activeCard.classList.remove('hidden');
  activeTitle.textContent = state.activeTimer.task_title;
  targetLabel.textContent = `Target: ${state.activeTimer.target_minutes}m`;

  const updateTick = () => {
    const startedMs = new Date(state.activeTimer.started_at).getTime();
    const sessionSecs = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
    const totalSecs = (state.activeTimer.prior_seconds || 0) + sessionSecs;
    const targetSecs = Math.max(1, state.activeTimer.target_minutes * 60);
    const exceeded = totalSecs > targetSecs;
    const pct = Math.min(100, Math.round((totalSecs / targetSecs) * 100));

    timerClock.textContent = formatHMS(totalSecs);
    progressFill.style.width = `${pct}%`;
    progressFill.classList.toggle('exceeded', exceeded);
    progressFill.classList.toggle('warn', !exceeded && pct >= 80);
    activeCard.classList.toggle('exceeded', exceeded);
    statusNote.textContent = exceeded
      ? `Target time exceeded by ${formatMins(totalSecs - targetSecs)}`
      : `${formatMins(targetSecs - totalSecs)} remaining`;
    window.desktopBridge?.updateTrayTooltip(
      `Running: ${state.activeTimer.task_title} (${formatHMS(totalSecs)})`
    );
  };

  updateTick();
  state.tickInterval = setInterval(updateTick, 1000);
  state.heartbeatInterval = setInterval(() => {
    if (state.activeTimer) {
      apiFetch('/timers/heartbeat', {
        method: 'POST',
        body: JSON.stringify({ time_log_id: state.activeTimer.id }),
      }).catch(() => {});
    }
  }, 30000);
}

function renderTasksList() {
  tasksList.innerHTML = '';
  const filtered =
    state.activeTab === 'OPEN'
      ? state.tasks.filter((t) => t.status !== 'COMPLETED')
      : state.tasks.filter((t) => t.status === 'COMPLETED');

  if (filtered.length === 0) {
    tasksList.innerHTML =
      state.activeTab === 'OPEN'
        ? '<p class="empty-msg">No pending tasks assigned.</p>'
        : '<p class="empty-msg">No completed tasks yet.</p>';
    return;
  }

  filtered.forEach((task) => {
    const div = document.createElement('div');
    div.className = 'task-item';

    const left = document.createElement('div');
    left.className = 'task-body';
    const titleRow = document.createElement('div');
    titleRow.className = 'task-title-row';

    const titleEl = document.createElement('span');
    titleEl.className = 'task-title';
    titleEl.textContent = task.title;
    titleRow.appendChild(titleEl);

    if (state.activeTab === 'OPEN') {
      const prio = document.createElement('span');
      prio.className = `pill pill-${(task.priority || 'MEDIUM').toLowerCase()}`;
      prio.textContent = task.priority || 'MEDIUM';
      titleRow.appendChild(prio);
    } else {
      const timeBadge = document.createElement('span');
      const isWithin = task.time_status === 'WITHIN_TIME';
      timeBadge.className = `pill ${isWithin ? 'pill-within' : 'pill-exceeded'}`;
      timeBadge.textContent = isWithin ? 'WITHIN TIME' : 'EXCEEDED';
      titleRow.appendChild(timeBadge);
    }

    left.appendChild(titleRow);

    if (task.description) {
      const descEl = document.createElement('div');
      descEl.className = 'task-desc';
      descEl.textContent = task.description;
      left.appendChild(descEl);
    }

    const meta = document.createElement('div');
    meta.className = 'task-meta';
    const trackedMins = Math.floor((task.actual_seconds || 0) / 60);
    const diffMins = Math.abs(trackedMins - task.target_minutes);
    const diffText =
      state.activeTab === 'COMPLETED'
        ? trackedMins <= task.target_minutes
          ? `· ${diffMins}m under`
          : `· ${diffMins}m over`
        : '';
    const projPart = task.project_name ? `${task.project_name} · ` : '';
    meta.textContent = `${projPart}By ${task.assigned_by_name || 'System'} · Target ${task.target_minutes}m · Tracked ${trackedMins}m ${diffText}`;
    left.appendChild(meta);

    const miniBar = document.createElement('div');
    miniBar.className = 'task-mini-bar';
    const miniFill = document.createElement('div');
    const pct = Math.min(100, Math.round(((task.actual_seconds || 0) / Math.max(1, task.target_minutes * 60)) * 100));
    miniFill.className = `task-mini-fill ${task.time_status === 'EXCEEDED' ? 'exceeded' : ''}`;
    miniFill.style.width = `${pct}%`;
    miniBar.appendChild(miniFill);
    left.appendChild(miniBar);

    div.appendChild(left);

    if (state.activeTab === 'OPEN') {
      const isRunning = state.activeTimer?.task_id === task.id;
      const btn = document.createElement('button');
      btn.className = 'btn-secondary';
      btn.disabled = Boolean(state.activeTimer);
      btn.textContent = isRunning ? 'Active' : 'Start';
      btn.addEventListener('click', () => startTimer(task));
      div.appendChild(btn);
    }

    tasksList.appendChild(div);
  });
}

async function loadDashboard() {
  const [meRes, activeRes, tasksRes] = await Promise.all([
    apiFetch('/auth/me'),
    apiFetch('/timers/active'),
    apiFetch('/tasks?mine=true'),
  ]);
  state.user = meRes.user;
  localStorage.setItem('hrms_user', JSON.stringify(meRes.user));
  state.activeTimer = activeRes.activeTimer;
  state.tasks = tasksRes.tasks || [];

  renderProfileSummary();
  renderActiveTimer();
  renderTasksList();
}

async function startTimer(task) {
  try {
    const res = await apiFetch('/timers/start', {
      method: 'POST',
      body: JSON.stringify({ task_id: task.id }),
    });
    state.activeTimer = {
      ...res.timer,
      task_title: task.title,
      target_minutes: task.target_minutes,
      prior_seconds: task.actual_seconds || 0,
    };
    window.desktopBridge?.notify('Timer Started', `Tracking: ${task.title}`);
    await loadDashboard();
  } catch (err) {
    alert(err.message);
  }
}

async function stopTimer(markCompleted) {
  if (!state.activeTimer) return;
  try {
    const res = await apiFetch('/timers/stop', {
      method: 'POST',
      body: JSON.stringify({
        time_log_id: state.activeTimer.id,
        mark_completed: markCompleted,
      }),
    });
    const summary = res.taskSummary;
    window.desktopBridge?.notify(
      markCompleted ? 'Task Completed' : 'Timer Paused',
      `${summary.title} — ${summary.time_status.replace('_', ' ')}`
    );
    state.activeTimer = null;
    await loadDashboard();
  } catch (err) {
    alert(err.message);
  }
}

function showAuthenticated() {
  loginView.classList.add('hidden');
  mainView.classList.remove('hidden');
  logoutBtn.classList.remove('hidden');
  portalBtn.classList.remove('hidden');
  userSubtitle.textContent = `${state.user.name} (${state.user.role})`;
  loadDashboard().catch((err) => alert(err.message));
}

portalBtn.addEventListener('click', async () => {
  portalBtn.disabled = true;
  try {
    const { code } = await apiFetch('/auth/desktop-handoff', { method: 'POST' });
    const webBase = state.webUrl.replace(/\/$/, '');
    await window.desktopBridge.openWebPortal(`${webBase}/sso?code=${encodeURIComponent(code)}&next=/leaves`);
  } catch (err) {
    alert(`Unable to open Web Portal: ${err.message}`);
  } finally {
    portalBtn.disabled = false;
  }
});

tabOpenBtn.addEventListener('click', () => {
  state.activeTab = 'OPEN';
  tabOpenBtn.classList.add('active');
  tabCompletedBtn.classList.remove('active');
  renderTasksList();
});

tabCompletedBtn.addEventListener('click', () => {
  state.activeTab = 'COMPLETED';
  tabCompletedBtn.classList.add('active');
  tabOpenBtn.classList.remove('active');
  renderTasksList();
});

document.getElementById('login-btn').addEventListener('click', async () => {
  loginError.classList.add('hidden');
  state.apiUrl = document.getElementById('api-url').value.trim().replace(/\/$/, '');
  state.webUrl = document.getElementById('web-url').value.trim().replace(/\/$/, '');
  localStorage.setItem('hrms_api_url', state.apiUrl);
  localStorage.setItem('hrms_web_url', state.webUrl);

  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;

  try {
    const data = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, client_type: 'desktop' }),
    });
    if (data.user.role === 'HR') {
      throw new Error('HR accounts use the Web Portal. Please sign in with an Employee or Team Leader account.');
    }
    state.token = data.accessToken || data.token;
    state.refreshToken = data.refreshToken || '';
    state.user = data.user;
    await window.desktopBridge.saveCredentials({ accessToken: state.token, refreshToken: state.refreshToken });
    localStorage.setItem('hrms_user', JSON.stringify(data.user));
    showAuthenticated();
  } catch (err) {
    loginError.textContent = err.message;
    loginError.classList.remove('hidden');
  }
});

logoutBtn.addEventListener('click', () => {
  if (state.refreshToken) {
    fetch(`${state.apiUrl}/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: state.refreshToken, client_type: 'desktop' }),
    }).catch(() => {});
  }
  stopIntervals();
  state.token = '';
  state.refreshToken = '';
  state.user = null;
  state.tasks = [];
  state.activeTimer = null;
  window.desktopBridge?.clearCredentials().catch(() => {});
  localStorage.removeItem('hrms_user');
  mainView.classList.add('hidden');
  logoutBtn.classList.add('hidden');
  portalBtn.classList.add('hidden');
  loginView.classList.remove('hidden');
  userSubtitle.textContent = 'Sign in to track your assigned tasks';
  window.desktopBridge?.updateTrayTooltip('HRMS Task Timer — Signed Out');
});

document.getElementById('stop-complete-btn').addEventListener('click', () => stopTimer(true));
document.getElementById('stop-pause-btn').addEventListener('click', () => stopTimer(false));
document.getElementById('refresh-btn').addEventListener('click', () => loadDashboard());

(async () => {
  const creds = await window.desktopBridge?.loadCredentials().catch(() => null);
  if (creds?.accessToken && state.user) {
    state.token = creds.accessToken;
    state.refreshToken = creds.refreshToken || '';
    showAuthenticated();
  }
})();
