const DAILY_GOAL = 68;

function getTodayKey() {
  const d = new Date();
  return `tasks_${d.getFullYear()}_${String(d.getMonth()+1).padStart(2,'0')}_${String(d.getDate()).padStart(2,'0')}`;
}

async function getState() {
  const key = getTodayKey();
  const result = await chrome.storage.local.get([key, 'goal', 'history', 'settings']);
  return {
    todayKey: key,
    count: result[key] || 0,
    goal: result.goal || DAILY_GOAL,
    history: result.history || [],
    settings: result.settings || {
      autoDetect: true,
      notifications: true,
      patterns: ['joinhandshake.com', 'multimango.io', 'feather.openai.com']
    }
  };
}

async function incrementTask(source) {
  const state = await getState();
  const newCount = state.count + 1;
  const timestamp = Date.now();

  const update = {};
  update[state.todayKey] = newCount;

  const history = state.history.slice(-200);
  history.push({ ts: timestamp, source: source || 'manual', count: newCount });
  update.history = history;

  await chrome.storage.local.set(update);

  updateBadge(newCount, state.goal);

  if (state.settings.notifications) {
    const pct = Math.round((newCount / state.goal) * 100);
    const milestones = [25, 50, 75, 100];
    const prevPct = Math.round(((newCount - 1) / state.goal) * 100);
    const hit = milestones.find(m => pct >= m && prevPct < m);
    if (hit) {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: 'icons/icon48.png',
        title: hit === 100 ? '🎉 Daily goal reached!' : `${hit}% of daily goal`,
        message: `${newCount} / ${state.goal} tasks completed today`
      });
    }
    if (newCount === state.goal) {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: 'icons/icon48.png',
        title: '✅ Goal reached! Keep going!',
        message: `You hit ${state.goal} tasks. Every extra task is a bonus.`
      });
    }
  }

  return newCount;
}

function updateBadge(count, goal) {
  const text = count >= 1000 ? `${Math.floor(count/1000)}k` : String(count);
  const color = count >= goal ? '#22c55e' : count >= goal * 0.75 ? '#f59e0b' : '#6366f1';
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}

async function decrementTask() {
  const state = await getState();
  if (state.count <= 0) return 0;
  const newCount = state.count - 1;
  const update = {};
  update[state.todayKey] = newCount;
  await chrome.storage.local.set(update);
  updateBadge(newCount, state.goal);
  return newCount;
}

async function resetToday() {
  const state = await getState();
  const update = {};
  update[state.todayKey] = 0;
  await chrome.storage.local.set(update);
  updateBadge(0, state.goal);
  return 0;
}

chrome.runtime.onInstalled.addListener(async () => {
  const state = await getState();
  updateBadge(state.count, state.goal);
  chrome.alarms.create('dailyReset', {
    when: getNextMidnight(),
    periodInMinutes: 24 * 60
  });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'dailyReset') {
    await chrome.storage.local.remove(getTodayKey());
    updateBadge(0, DAILY_GOAL);
  }
});

function getNextMidnight() {
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
  return midnight.getTime();
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'manual-count') {
    const count = await incrementTask('hotkey');
    const state = await getState();
    chrome.action.setBadgeText({ text: String(count) });
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon48.png',
      title: 'Task counted (hotkey)',
      message: `${count} / ${state.goal} tasks today`
    });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'GET_STATE') {
    getState().then(sendResponse);
    return true;
  }
  if (msg.type === 'INCREMENT') {
    incrementTask(msg.source || 'auto').then(count => sendResponse({ count }));
    return true;
  }
  if (msg.type === 'DECREMENT') {
    decrementTask().then(count => sendResponse({ count }));
    return true;
  }
  if (msg.type === 'RESET_TODAY') {
    resetToday().then(count => sendResponse({ count }));
    return true;
  }
  if (msg.type === 'SET_GOAL') {
    chrome.storage.local.set({ goal: msg.goal }).then(async () => {
      const state = await getState();
      updateBadge(state.count, msg.goal);
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg.type === 'SAVE_SETTINGS') {
    chrome.storage.local.set({ settings: msg.settings }).then(() => sendResponse({ ok: true }));
    return true;
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete') {
    const state = await getState();
    updateBadge(state.count, state.goal);
  }
});
