const TASK_MINS = 7;

async function getState() {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type: 'GET_STATE' }, resolve);
  });
}

function fmtTime(ms) {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m ago`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function fmtSource(src) {
  const map = {
    'fetch-intercept': 'API',
    'xhr-intercept': 'API',
    'dom-popup': 'popup',
    'button-click': 'button',
    'url-navigation': 'nav',
    'hotkey': '⌨ key',
    'manual': '+ manual',
    'popup-manual': '+ manual',
    'auto': 'auto'
  };
  return map[src] || src;
}

function getPacingText(count, goal, history) {
  if (count === 0) return 'Start your first task to see pacing info.';
  const pct = Math.round((count / goal) * 100);
  if (count >= goal) return `🎉 Goal reached! You've done ${count} tasks — keep going if you want more.`;

  const now = Date.now();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const msElapsed = now - todayStart.getTime();
  const hrsElapsed = msElapsed / 3_600_000;

  const remaining = goal - count;
  const minsNeeded = remaining * TASK_MINS;
  const hrs = Math.floor(minsNeeded / 60);
  const mins = minsNeeded % 60;
  const timeStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;

  const ratePerHr = hrsElapsed > 0 ? count / hrsElapsed : 0;
  const projectedEndOfDay = ratePerHr > 0 ? count + (ratePerHr * (24 - hrsElapsed)) : null;

  if (projectedEndOfDay !== null && projectedEndOfDay >= goal) {
    return `On pace ✓ — ~${timeStr} of work left to hit ${goal}.`;
  } else if (projectedEndOfDay !== null) {
    return `${remaining} tasks left — needs ~${timeStr} more. Pick up the pace a bit.`;
  }
  return `${remaining} tasks left. About ${timeStr} of work at 7 min/task.`;
}

function render(state) {
  const { count, goal, history } = state;
  const pct = Math.min(100, Math.round((count / goal) * 100));
  const left = Math.max(0, goal - count);
  const isComplete = count >= goal;

  document.getElementById('count-big').textContent = count;
  document.getElementById('count-big').className = 'count-big' + (isComplete ? ' complete' : '');
  document.getElementById('goal-display').textContent = goal;
  document.getElementById('stat-done').textContent = count;
  document.getElementById('stat-left').textContent = left;
  document.getElementById('stat-pct').textContent = pct + '%';

  const fill = document.getElementById('progress-fill');
  fill.style.width = pct + '%';
  fill.className = 'progress-bar-fill' + (isComplete ? ' complete' : '');

  document.getElementById('pacing-text').innerHTML =
    getPacingText(count, goal, history).replace(/(\d+h?\s?\d*m?)/, '<strong>$1</strong>');

  const todayKey = state.todayKey;
  const todayHistory = (history || [])
    .filter(h => {
      const d = new Date(h.ts);
      const k = `tasks_${d.getFullYear()}_${String(d.getMonth()+1).padStart(2,'0')}_${String(d.getDate()).padStart(2,'0')}`;
      return k === todayKey;
    })
    .slice(-10)
    .reverse();

  const listEl = document.getElementById('history-list');
  if (todayHistory.length === 0) {
    listEl.innerHTML = '<div style="color: var(--muted); font-size: 11px; padding: 6px 0;">No tasks counted yet today.</div>';
  } else {
    listEl.innerHTML = todayHistory.map(h => `
      <div class="history-item">
        <span class="hi-time">${fmtTime(Date.now() - h.ts)}</span>
        <span class="hi-source">${escapeHtml(fmtSource(h.source))}</span>
        <span class="hi-count">#${h.count}</span>
      </div>
    `).join('');
  }

  const settings = state.settings || {};
  document.getElementById('goal-input').value = goal;
  if (document.getElementById('auto-detect-toggle'))
    document.getElementById('auto-detect-toggle').checked = settings.autoDetect !== false;
  if (document.getElementById('notif-toggle'))
    document.getElementById('notif-toggle').checked = settings.notifications !== false;
}

document.addEventListener('DOMContentLoaded', async () => {
  let state = await getState();
  render(state);

  document.getElementById('btn-add').addEventListener('click', async () => {
    const { count } = await new Promise(r =>
      chrome.runtime.sendMessage({ type: 'INCREMENT', source: 'popup-manual' }, r));
    state = await getState();
    state.count = count;
    render(state);
  });

  document.getElementById('btn-undo').addEventListener('click', async () => {
    await new Promise(r => chrome.runtime.sendMessage({ type: 'DECREMENT' }, r));
    state = await getState();
    render(state);
  });

  document.getElementById('btn-reset').addEventListener('click', async () => {
    if (!confirm('Reset today\'s count to 0?')) return;
    await new Promise(r => chrome.runtime.sendMessage({ type: 'RESET_TODAY' }, r));
    state = await getState();
    render(state);
  });

  document.getElementById('settings-toggle').addEventListener('click', () => {
    document.getElementById('settings-panel').classList.toggle('open');
  });

  document.getElementById('save-settings').addEventListener('click', async () => {
    const goal = parseInt(document.getElementById('goal-input').value, 10);
    if (goal > 0) {
      await new Promise(r => chrome.runtime.sendMessage({ type: 'SET_GOAL', goal }, r));
    }
    const settings = {
      autoDetect: document.getElementById('auto-detect-toggle').checked,
      notifications: document.getElementById('notif-toggle').checked,
      patterns: ['joinhandshake.com', 'multimango.io', 'feather.openai.com']
    };
    await new Promise(r => chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings }, r));
    state = await getState();
    render(state);
    document.getElementById('settings-panel').classList.remove('open');
  });

  setInterval(async () => {
    state = await getState();
    render(state);
  }, 10000);
});
