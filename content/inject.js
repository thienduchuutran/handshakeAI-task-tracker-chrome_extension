// Runs in the page's MAIN world (see manifest content_scripts) so it can see the
// page's own fetch / XMLHttpRequest / history — things an isolated-world content
// script cannot reach. On a detected task submission it posts a message that
// content/detector.js (isolated world) relays to the service worker.
(() => {
  function notify(source) {
    window.postMessage({ __hsTracker: true, source }, '*');
  }

  // ── STRATEGY 1: XHR/Fetch network intercept ────────────────────────────────
  // Catches API calls that fire when submit is clicked.
  const SUBMIT_URL_PATTERNS = [
    /\/tasks\/[^/]+\/submit/i,
    /\/submit[-_]?task/i,
    /\/annotation[s]?\/submit/i,
    /\/task[-_]?submission/i,
    /\/complete[-_]?task/i,
    /\/task[s]?\/complete/i,
    /\/responses\/submit/i,
    /\/label[s]?\/submit/i,
    /\/work[-_]?item[s]?\/submit/i,
    /task[_-]?complete/i,
    /\/finish[-_]?task/i,
  ];

  const SUBMIT_METHODS = new Set(['POST', 'PUT', 'PATCH']);

  function isSubmitUrl(url) {
    return SUBMIT_URL_PATTERNS.some(p => p.test(url));
  }

  // Intercept fetch
  const origFetch = window.fetch;
  window.fetch = function(input, init) {
    const url = typeof input === 'string' ? input : input?.url;
    const method = (init?.method || (input?.method) || 'GET').toUpperCase();
    if (url && SUBMIT_METHODS.has(method) && isSubmitUrl(url)) {
      return origFetch.apply(this, arguments).then(response => {
        if (response.ok) {
          notify('fetch-intercept');
        }
        return response;
      });
    }
    return origFetch.apply(this, arguments);
  };

  // Intercept XHR
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url) {
    this._trackerMethod = method?.toUpperCase();
    this._trackerUrl = url;
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function() {
    if (this._trackerMethod && SUBMIT_METHODS.has(this._trackerMethod) && isSubmitUrl(this._trackerUrl || '')) {
      this.addEventListener('load', () => {
        if (this.status >= 200 && this.status < 300) {
          notify('xhr-intercept');
        }
      });
    }
    return origSend.apply(this, arguments);
  };
})();
