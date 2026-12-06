/* Steering torque for the Windows desktop launcher. Input and motor output have separate paths. */
(function (B) {
  'use strict';

  const REQUEST_TIMEOUT_MS = 300;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  B.createForceFeedback = function (store) {
    const $ = (id) => document.getElementById(id);
    const toggle = $('ffEnable'), strength = $('ffStrength'), centering = $('ffCentering'), damping = $('ffDamping'), invert = $('ffInvert');
    const test = $('bFFTest'), status = $('ffStatus');
    const native = () => window.BD_WHEEL_FEEDBACK === true;
    let connected = false, running = false, pending = false, testUntil = 0, lastSend = 0;
    let sequence = 0, lastSteer = null, smoothed = 0, feedbackStatus = '';
    toggle.checked = !!store.get('ff.enabled', false);
    invert.checked = !!store.get('ff.invert', false);

    function bindSlider(el, key, fallback) {
      el.value = store.get(key, fallback);
      const label = el.nextElementSibling;
      const update = () => { label.textContent = `${el.value}%`; };
      el.oninput = () => { update(); store.set(key, +el.value); };
      update();
    }

    bindSlider(strength, 'ff.strength', 45);
    bindSlider(centering, 'ff.centering', 40);
    bindSlider(damping, 'ff.damping', 15);
    invert.onchange = () => store.set('ff.invert', invert.checked);

    async function send(action, force = 0) {
      sequence = Math.max(sequence + 1, performance.timeOrigin + performance.now());
      const sentSequence = sequence;
      const controller = action === 'stop' ? null : new AbortController();
      const timeout = controller && setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch('/__wheel_feedback', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
          body: JSON.stringify({ action, force, sequence: sentSequence }), keepalive: action === 'stop',
          signal: controller?.signal,
        });
        if (!response.ok) throw new Error('Wheel output unavailable');
        if (action !== 'stop') {
          const { status: responseStatus } = await response.json();
          if (sentSequence === sequence) feedbackStatus = responseStatus;
        }
      } catch {
        if (action !== 'stop' && sentSequence === sequence) feedbackStatus = 'The Windows wheel output is unavailable.';
      } finally {
        if (controller) clearTimeout(timeout);
      }
    }

    function stop() {
      if (running || testUntil) send('stop');
      running = false;
      testUntil = 0;
      lastSteer = null;
      smoothed = 0;
    }

    toggle.onchange = () => { store.set('ff.enabled', toggle.checked); if (!toggle.checked) stop(); };
    addEventListener('blur', stop);
    addEventListener('pagehide', stop);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    test.onclick = async () => {
      if (!native() || !connected || document.hidden || !document.hasFocus() || testUntil) return;
      feedbackStatus = 'Sending a short test pulse…';
      const deadline = performance.now() + 425;
      testUntil = deadline;
      await send('test');
      if (testUntil === deadline) setTimeout(() => { if (testUntil === deadline) send('status'); }, 220);
    };

    return {
      update(dt, wheelSteer, car, driving, tuning) {
        connected = wheelSteer !== null;
        const focused = document.hasFocus() && !document.hidden;
        const now = performance.now();
        if (native() && connected && focused && driving && toggle.checked) {
          running = true;
          const speed = Math.abs(car.u) || 0;
          const lateralLoad = car.fyF / (car.spec.m * window.DriftPhysics.G * car.spec.fw);
          const slip = (Math.abs(car.ta[0]) + Math.abs(car.ta[1])) / 2;
          // More slip shortens pneumatic trail, so the wheel lightens as the front tyres slide.
          const trail = 1 / (1 + (slip / 0.26) ** 2);
          const aligning = car.air ? 0 : clamp(lateralLoad * 1.45, -1, 1) * trail * clamp(speed / 5, 0, 1);
          const speedOfWheel = lastSteer === null || dt <= 0 ? 0 : (wheelSteer - lastSteer) / dt;
          lastSteer = wheelSteer;
          // Positive game steering is left; positive motor force turns right.
          const resistance = clamp(speedOfWheel / 4, -1, 1) * (+damping.value / 100);
          const offset = Math.max(0, Math.abs(wheelSteer) - 0.008);
          const spring = Math.sign(wheelSteer) * (1 - Math.exp(-4 * offset)) * (+centering.value / 100);
          const force = (aligning + spring + resistance) * (+strength.value / 100) * (invert.checked ? -1 : 1);
          smoothed += (force - smoothed) * Math.min(1, dt / 0.045);
          if (!pending && now - lastSend >= 25) {
            lastSend = now;
            pending = true;
            send('drive', clamp(smoothed, -0.65, 0.65)).finally(() => { pending = false; });
          }
        } else if (!(native() && connected && focused && tuning && now < testUntil)) stop();

        if (tuning) {
          test.disabled = !native() || !connected || !focused || !!testUntil;
          const message = !native() ? 'Force feedback is available in the Windows desktop game.'
            : !connected ? 'Connect your G923, then press a wheel button.'
            : feedbackStatus || 'Hold the wheel and use Test pulse to check the motor.';
          if (status.textContent !== message) status.textContent = message;
        }
      },
    };
  };
})(window.BD);
