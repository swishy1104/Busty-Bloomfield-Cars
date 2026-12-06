// Run with node tools/force_feedback_check.js. No native endpoint or hardware is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function check() {
  const elements = new Map();
  const document = {
    hidden: false,
    hasFocus: () => true,
    addEventListener() {},
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { nextElementSibling: {} });
      return elements.get(id);
    },
  };
  let now = 100;
  const pendingTimers = new Map();
  const requests = [];
  const BD = {};
  const source = fs.readFileSync(path.join(__dirname, '..', 'force-feedback.js'), 'utf8');
  vm.runInNewContext(source, {
    window: { BD, BD_WHEEL_FEEDBACK: true, DriftPhysics: { G: 9.81 } },
    document,
    AbortController,
    addEventListener() {},
    performance: { timeOrigin: 1000, now: () => now },
    setTimeout(callback, ms) {
      const token = Symbol();
      pendingTimers.set(token, { callback, at: now + ms });
      return token;
    },
    clearTimeout: token => pendingTimers.delete(token),
    fetch(_url, options) {
      const request = JSON.parse(options.body);
      requests.push(request);
      if (requests.length !== 1) return Promise.resolve({ ok: true, json: async () => ({ status: 'Connected' }) });
      return new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(new Error('Timed out')));
      });
    },
  });
  const settings = { 'ff.enabled': true };
  const feedback = BD.createForceFeedback({ get: (key, fallback) => settings[key] ?? fallback, set() {} });
  const car = { u: 0, fyF: 0, spec: { m: 1200, fw: 0.5 }, ta: [0, 0] };
  feedback.update(0.016, 0.4, car, true, false);
  assert.equal(requests[0].action, 'drive');
  assert(requests[0].force > 0);

  now += 500;
  for (const [token, timer] of pendingTimers) {
    if (timer.at > now) continue;
    pendingTimers.delete(token);
    timer.callback();
  }
  await new Promise(setImmediate);
  feedback.update(0.016, 0.4, car, true, false);
  assert.equal(requests.length, 2, 'a stalled request must allow new drive updates after its deadline');
  assert.equal(requests[1].action, 'drive');
  feedback.update(0.016, 0.4, car, false, false);
  assert.equal(requests[2].action, 'stop', 'pausing still sends stop while a drive request is in flight');
  assert(requests[2].sequence > requests[1].sequence);
  console.log('Force-feedback check passed.');
}

check().catch(error => { console.error(error); process.exitCode = 1; });
