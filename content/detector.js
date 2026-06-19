(() => {
  let lastDetected = 0;
  const COOLDOWN_MS = 5000;

  function debounced(source) {
    const now = Date.now();
    if (now - lastDetected < COOLDOWN_MS) return;
    lastDetected = now;
    chrome.runtime.sendMessage({ type: 'INCREMENT', source }, () => {
      if (chrome.runtime.lastError) return;
      showToast(`✓ Task counted (${source})`);
    });
  }

  function showToast(msg) {
    const existing = document.getElementById('hs-tracker-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.id = 'hs-tracker-toast';
    toast.textContent = msg;
    toast.style.cssText = `
      position: fixed;
      bottom: 24px;
      right: 24px;
      background: #1e1e2e;
      color: #cdd6f4;
      font-family: -apple-system, sans-serif;
      font-size: 13px;
      font-weight: 500;
      padding: 10px 16px;
      border-radius: 8px;
      z-index: 2147483647;
      pointer-events: none;
      opacity: 0;
      transform: translateY(8px);
      transition: opacity 0.2s ease, transform 0.2s ease;
      box-shadow: 0 4px 12px rgba(0,0,0,0.4);
      border-left: 3px solid #a6e3a1;
    `;
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

  // ── STRATEGY 2: DOM mutation — watch for confirmation popup ───────────────
  // Handshake docs describe a confirmation popup after submit that shows time spent.
  // We look for confirmation/success text appearing in the DOM.
  const SUCCESS_PATTERNS = [
    /task\s+submitted/i,
    /submission\s+(confirmed|complete|successful)/i,
    /task\s+(complete|done|finished)/i,
    /successfully\s+submitted/i,
    /your\s+submission/i,
    /response\s+submitted/i,
  ];

  const observedNodes = new WeakSet();

  const domObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (observedNodes.has(node)) continue;
        observedNodes.add(node);
        const text = node.textContent || '';
        const isModal = node.matches?.('[role="dialog"], [role="alertdialog"], .modal, .dialog, [class*="modal"], [class*="popup"], [class*="confirm"]');
        if (isModal && SUCCESS_PATTERNS.some(p => p.test(text))) {
          debounced('dom-popup');
        }
      }
    }
  });

  domObserver.observe(document.body || document.documentElement, {
    childList: true,
    subtree: true
  });

  // ── STRATEGY 3: Button click intercept ────────────────────────────────────
  // Catch submit button clicks directly as a fallback.
  const SUBMIT_BUTTON_PATTERNS = [
    /submit\s*task/i,
    /submit\s*annotation/i,
    /submit\s*response/i,
    /finish\s*task/i,
    /complete\s*task/i,
    /mark\s*(as\s*)?complete/i,
  ];

  function isSubmitButton(el) {
    const text = el.textContent?.trim() || '';
    const label = el.getAttribute('aria-label') || '';
    const title = el.getAttribute('title') || '';
    return SUBMIT_BUTTON_PATTERNS.some(p => p.test(text) || p.test(label) || p.test(title));
  }

  // Track which buttons we've decorated
  function decorateButtons() {
    const candidates = document.querySelectorAll('button, [role="button"], input[type="submit"]');
    candidates.forEach(btn => {
      if (btn._trackerDecorated) return;
      if (isSubmitButton(btn)) {
        btn._trackerDecorated = true;
        btn.addEventListener('click', () => {
          // Use a short delay so the actual submission fires first
          setTimeout(() => debounced('button-click'), 300);
        }, { capture: true });
      }
    });
  }

  // Re-run button decoration when DOM changes (SPA navigation adds new buttons)
  const buttonObserver = new MutationObserver(() => {
    clearTimeout(buttonObserver._timer);
    buttonObserver._timer = setTimeout(decorateButtons, 400);
  });
  buttonObserver.observe(document.body || document.documentElement, {
    childList: true, subtree: true
  });

  // Initial decoration pass
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', decorateButtons);
  } else {
    decorateButtons();
  }

  // ── Bridge: relay detections from the MAIN-world inject.js ──────────────────
  // inject.js patches the page's fetch/XHR/history (Strategies 1 & 4, which cannot
  // run from this isolated world) and posts here. We funnel those through the same
  // cooldown as the DOM/button strategies so a single submit isn't counted twice.
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__hsTracker !== true || typeof data.source !== 'string') return;
    debounced(data.source);
  });

  // ── Listen for messages from popup ─────────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'MANUAL_COUNT_FROM_POPUP') {
      debounced('popup-manual');
    }
  });
})();
