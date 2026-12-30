// Runs in the page (MAIN world) before Scaler's scripts, so Scaler uses the wrapped fetch/XHR.
(() => {
  const EVALUATE = /\/api\/v2\/tests\/(\d+)\/problems\/(\d+)\/evaluate\/?(?:\?|$)/;

  function report(url, body, responseText) {
    const m = EVALUATE.exec(url);
    if (!m) return;
    let req = {};
    let res = {};
    try { req = typeof body === 'string' ? JSON.parse(body) : {}; } catch { /* not JSON */ }
    if (req.submission_type !== 'submit') return;
    try { res = JSON.parse(responseText); } catch { /* not JSON */ }
    window.postMessage({
      source: 'greentick',
      type: 'submit',
      testId: Number(m[1]),
      problemId: Number(m[2]),
      submissionId: res.submission_id ?? null,
      evaluationId: res.id ?? null,
      at: Date.now(),
    }, location.origin);
  }

  const originalFetch = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    const method = (init?.method || input?.method || 'GET').toUpperCase();
    const promise = originalFetch.apply(this, arguments);
    if (method === 'POST' && EVALUATE.test(url)) {
      promise.then(r => r.clone().text()).then(t => report(url, init?.body, t)).catch(() => {});
    }
    return promise;
  };

  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__shMethod = String(method).toUpperCase();
    this.__shUrl = String(url);
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    if (this.__shMethod === 'POST' && EVALUATE.test(this.__shUrl)) {
      this.addEventListener('load', () => {
        try { report(this.__shUrl, body, this.responseText); } catch { /* ignore */ }
      });
    }
    return send.apply(this, arguments);
  };
})();
