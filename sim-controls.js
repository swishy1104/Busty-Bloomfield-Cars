/* Calibration and input for wheels, pedals and shifters exposed by the Gamepad API. */
(function (B) {
  'use strict';

  const AXES = [['steer', 'Steering wheel'], ['gas', 'Accelerator'], ['brake', 'Brake'], ['clutch', 'Clutch'], ['handbrake', 'Handbrake']];
  const ACTIONS = [['camera', 'Change camera'], ['pause', 'Pause / resume']];
  const SEQUENTIAL = [['up', 'Shift up'], ['down', 'Shift down']];
  const GEARS = [['gear-1', 'Reverse'], ['gear1', '1st gear'], ['gear2', '2nd gear'], ['gear3', '3rd gear'], ['gear4', '4th gear'], ['gear5', '5th gear'], ['gear6', '6th gear']];
  const SHIFTERS = { off: [], sequential: SEQUENTIAL, h: GEARS };
  const ACTION_KEYS = ACTIONS.map(([key]) => key);
  const TEST_BUTTONS = SEQUENTIAL.concat(ACTIONS);
  const TEST_INPUT_KEYS = TEST_BUTTONS.concat(GEARS).map(([key]) => key);
  // G923 Xbox/PC in G HUB's PC mode. These are Chromium's raw indices on Windows.
  const G923_ID = /(?:\bVendor:\s*046d\s+Product:\s*c26e\b|^046d[-:]c26e(?:-|$)|\bG923\b.*\bXbox\b)/i;
  const G923_NAME = 'Logitech G923 Xbox/PC';
  const G923_AXES = { steer: [0, 0, -1, 1], gas: [1, 1, -1], brake: [2, 1, -1], clutch: [5, 1, -1] };
  const G923_BUTTONS = { handbrake: 0, camera: 3, up: 4, down: 5, pause: 6, 'gear-1': 11, gear1: 12, gear2: 13, gear3: 14, gear4: 15, gear5: 16, gear6: 17 };
  const PEDALS = ['gas', 'brake', 'clutch'];
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const buttonValue = (button) => button ? Math.max(button.value || 0, button.pressed && !button.value ? 1 : 0) : undefined;
  const readRaw = (pad, binding) => binding.kind === 'axis' ? pad.axes[binding.channel] : buttonValue(pad.buttons[binding.channel]);
  const padName = (pad) => pad.id.replace(/\s*\((?:STANDARD GAMEPAD|Vendor:).*$/i, '').trim() || 'Controller';
  const gearName = (gear) => gear === -1 ? 'R' : gear === 0 ? 'N' : String(gear);
  const readLever = (pressed) => {
    const positions = pressed.filter((key) => key.startsWith('gear'));
    return positions.length === 1 ? Number(positions[0].slice(4)) : positions.length ? null : 0;
  };
  const makeShifter = (source) => ({ source, lastLever: 0, armed: new Set(), held: new Set() });
  const setText = (el, value) => { if (el.textContent !== value) el.textContent = value; };

  function g923Bindings(pad) {
    if (!pad) return {};
    const device = { id: pad.id, index: pad.index, name: G923_NAME };
    const bindings = {};
    for (const [key, [channel, rest, end, right]] of Object.entries(G923_AXES)) {
      if (channel < pad.axes.length) bindings[key] = { ...device, kind: 'axis', channel, rest, end, right };
    }
    for (const [key, channel] of Object.entries(G923_BUTTONS)) {
      if (channel < pad.buttons.length) bindings[key] = { ...device, kind: 'button', channel, rest: 0, end: 1 };
    }
    return bindings;
  }

  function deviceFor(devices, binding) {
    if (!binding) return;
    // Prefer the original slot, but recover after reconnect when the ID is unique.
    const original = devices.find((d) => d.index === binding.index && d.id === binding.id);
    if (original) return original;
    const matches = devices.filter((d) => d.id === binding.id);
    if (matches.length === 1) return matches[0];
  }

  function strongestInput(devices, baseline, axisOnly) {
    let best = null, distance = 0.15;
    for (const pad of devices) {
      const rest = baseline.find((d) => d.index === pad.index && d.id === pad.id);
      if (!rest) continue;
      const channels = [['axis', pad.axes, rest.axes]];
      if (!axisOnly) channels.push(['button', pad.buttons.map(buttonValue), rest.buttons]);
      for (const [kind, current, initial] of channels) {
        for (let channel = 0; channel < current.length; channel++) {
          const delta = Math.abs(current[channel] - initial[channel]);
          if (delta > distance) {
            distance = delta;
            best = { id: pad.id, index: pad.index, name: padName(pad), kind, channel, rest: initial[channel], end: current[channel] };
          }
        }
      }
    }
    return best;
  }

  function valueOf(devices, binding, steer) {
    const pad = deviceFor(devices, binding);
    if (!pad) return null;
    const raw = readRaw(pad, binding);
    if (!Number.isFinite(raw) || !Number.isFinite(binding.rest) || !Number.isFinite(binding.end)) return null;
    const span = binding.end - binding.rest;
    if (!Number.isFinite(span) || span === 0) return null;
    const delta = raw - binding.rest;
    if (steer) {
      const rightSpan = binding.right - binding.rest;
      if (!Number.isFinite(rightSpan) || rightSpan === 0 || Math.sign(rightSpan) === Math.sign(span)) return null;
      const left = delta / span;
      return clamp(left >= 0 ? left : -delta / rightSpan, -1, 1);
    }
    return clamp(delta / span, 0, 1);
  }

  B.createSimControls = function (store) {
    const $ = (id) => document.getElementById(id);
    const saved = store.get('simBindings', null);
    const bindings = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    let mode = store.get('simShifter', 'auto');
    if (mode !== 'auto' && !Object.hasOwn(SHIFTERS, mode)) mode = 'auto';
    let devices = [], capture = null, profile = {}, profilePad = null;
    let shifter = makeShifter('sequential'), test = null;
    const bindingFor = (key) => Object.hasOwn(bindings, key) ? bindings[key] : profile[key];
    const rows = new Map(), releasedPedals = new Set(), heldActions = new Set();
    const status = $('simStatus'), prompt = $('simPrompt'), cancel = $('bSimCancel');
    const modeButtons = $('segSimShifter').querySelectorAll('button');
    const rotation = $('simRotation');
    rotation.value = clamp(Number(store.get('simRotation', 900)) || 900, 180, 1080);
    const showRotation = () => { rotation.nextElementSibling.textContent = `${rotation.value}°`; };
    rotation.oninput = () => { showRotation(); store.set('simRotation', +rotation.value); };
    showRotation();
    const testDevices = $('simTestDevices'), testFocus = $('simTestFocus'), testReadings = $('simTestReadings');
    const testGear = $('simTestGear'), testSource = $('simTestSource'), testLever = $('simTestLever'), testRaw = $('simTestRaw'), testRawData = $('simTestRawData');
    const testButtons = { up: $('simTestUp'), down: $('simTestDown'), camera: $('simTestCamera'), pause: $('simTestPause') };
    const testAxes = new Map();

    for (const [key, label] of AXES) {
      const row = document.createElement('div'), name = document.createElement('span'), meter = document.createElement('span');
      const fill = document.createElement('i'), reading = document.createElement('span');
      row.className = 'simTestAxis'; row.dataset.input = key; name.textContent = label;
      meter.className = key === 'steer' ? 'simTestMeter centered' : 'simTestMeter';
      meter.setAttribute('aria-hidden', 'true'); meter.append(fill);
      reading.className = 'simTestValue';
      row.append(name, meter, reading); $('simTestAxes').append(row);
      testAxes.set(key, { fill, reading });
    }

    function setPrompt(message) {
      prompt.textContent = message;
      cancel.hidden = !capture;
    }

    function stopCapture(message = '') {
      capture = null;
      setPrompt(message);
    }

    function bind(key, label) {
      if (!capture || capture.key !== key) {
        if (!devices.length) { setPrompt('Activate your devices by moving a control or pressing a button, then try again.'); return; }
        capture = { key, baseline: devices.map((pad) => ({ id: pad.id, index: pad.index, axes: Array.from(pad.axes), buttons: pad.buttons.map(buttonValue) })) };
        const action = key.startsWith('gear') ? `Move the shifter into ${label.toLowerCase()}.` : `Fully press ${label.toLowerCase()}.`;
        setPrompt(key === 'steer' ? 'Turn the wheel fully left. Hold it there and click Capture.' : `${action} Hold the control there and click Capture.`);
        return;
      }
      let binding;
      if (capture.left) {
        binding = capture.left;
        const pad = devices.find((d) => d.index === binding.index && d.id === binding.id);
        const right = pad && readRaw(pad, binding);
        if (!Number.isFinite(right) || (right - binding.rest) * Math.sign(binding.end - binding.rest) >= -0.15) {
          setPrompt('Turn the same wheel fully right. Hold it there and click Capture.');
          return;
        }
        binding.right = right;
      } else {
        binding = strongestInput(devices, capture.baseline, key === 'steer');
        if (!binding) { setPrompt('No movement detected. Hold the control fully engaged and click Capture again.'); return; }
        if (key === 'steer') {
          capture.left = binding;
          setPrompt('Turn the wheel fully right. Hold it there and click Capture.');
          return;
        }
      }

      const conflict = activeKeys.find((other) => {
        const mapped = bindingFor(other);
        if (other === key || !mapped || mapped.id !== binding.id || deviceFor(devices, mapped) !== deviceFor(devices, binding) || mapped.kind !== binding.kind || mapped.channel !== binding.channel) return false;
        return other === 'steer' || key === 'steer' || Math.sign(mapped.end - mapped.rest) === Math.sign(binding.end - binding.rest);
      });
      if (conflict) {
        stopCapture(`That input is already assigned to ${rows.get(conflict).label.toLowerCase()}. Release all controls before trying again.`);
        return;
      }
      bindings[key] = binding;
      releasedPedals.delete(key);
      store.set('simBindings', bindings);
      stopCapture(`${label} saved. Release the control before binding another.`);
    }

    function addRow(parent, key, label) {
      const row = document.createElement('div'), name = document.createElement('span'), live = document.createElement('span');
      const bindButton = document.createElement('button'), resetButton = document.createElement('button');
      row.className = 'simControl'; live.className = 'fine'; name.textContent = label;
      bindButton.className = resetButton.className = 'btn ghost small';
      bindButton.onclick = () => bind(key, label);
      resetButton.onclick = () => {
        const restore = profile[key] && Object.hasOwn(bindings, key);
        if (profile[key] && !restore) bindings[key] = null;
        else delete bindings[key];
        if (restore) releasedPedals.delete(key);
        store.set('simBindings', bindings);
        stopCapture(restore ? `${label} restored to the G923 profile.` : `${label} cleared.`);
        bindButton.focus();
      };
      row.append(name, live, bindButton, resetButton);
      $(parent).append(row);
      rows.set(key, { label, live, bindButton, resetButton });
    }

    for (const [key, label] of AXES) addRow('simAxes', key, label);
    for (const [key, label] of ACTIONS) addRow('simActions', key, label);
    for (const [key, label] of SEQUENTIAL) addRow('simSequential', key, label);
    for (const [key, label] of GEARS) addRow('simGears', key, label);

    let shiftKeys, inputKeys, activeKeys;
    const sharesShifters = () => !!profilePad && (mode === 'auto' || mode === 'h');

    function showMode() {
      const shared = sharesShifters();
      const sequential = shared || mode === 'sequential', hPattern = shared || mode === 'h';
      const inputs = shared ? SEQUENTIAL.concat(GEARS) : SHIFTERS[mode] || [];
      shiftKeys = inputs.map(([key]) => key);
      inputKeys = shiftKeys.concat(ACTION_KEYS);
      activeKeys = AXES.map(([key]) => key).concat(inputKeys);
      for (const button of modeButtons) {
        const selected = button.dataset.v === mode;
        button.classList.toggle('on', selected);
        button.setAttribute('aria-pressed', selected);
      }
      $('simSequential').hidden = !sequential;
      $('simGears').hidden = !hPattern;
      $('simShiftHelp').textContent = shared ? 'Pull either paddle to shift. Move the lever into a gear to switch back to H-pattern.'
        : hPattern ? 'Releasing the lever into neutral selects N.'
        : sequential ? 'Shift down from first to reach neutral, then shift down again for reverse.' : '';
    }
    for (const button of modeButtons) button.onclick = () => {
      mode = button.dataset.v;
      store.set('simShifter', mode);
      stopCapture();
      shifter = makeShifter(mode === 'h' ? 'h' : 'sequential');
      showMode();
    };
    cancel.onclick = () => { const row = capture && rows.get(capture.key); stopCapture(); if (row) row.bindButton.focus(); };
    showMode();

    function valueFor(key) {
      const binding = bindingFor(key), value = valueOf(devices, binding, key === 'steer');
      if (value === null || !profilePad || binding.kind !== 'axis' || !PEDALS.includes(key) || releasedPedals.has(key)
        || deviceFor(devices, binding) !== profilePad) return value;
      // Chromium can report zero on a new raw axis. For inverted pedals zero would mean half-pressed.
      if (value <= 0.05) releasedPedals.add(key);
      return 0;
    }

    function updateProfile() {
      const wheel = devices.find((pad) => !pad.mapping && G923_ID.test(pad.id) && pad.axes.length >= 3 && pad.buttons.length >= 6);
      const changed = wheel?.id !== profilePad?.id || wheel?.index !== profilePad?.index || wheel?.buttons.length !== profilePad?.buttons.length || wheel?.axes.length !== profilePad?.axes.length;
      profilePad = wheel;
      if (changed) {
        profile = g923Bindings(wheel);
        shifter = makeShifter(mode === 'h' ? 'h' : 'sequential');
        test = null;
        releasedPedals.clear();
      }
      if (changed && (mode === 'auto' || mode === 'h')) showMode();
    }

    function deviceStatus() {
      return devices.length ? devices.map((pad) => pad === profilePad ? G923_NAME + ' · Automatic profile' : padName(pad)).join(' · ')
        : 'Press a button or move a control to detect your devices. For a G923, keep Logitech G HUB running.';
    }

    function updatePanel() {
      setText(status, deviceStatus());
      for (const key of activeKeys) {
        const row = rows.get(key), binding = bindingFor(key), value = valueFor(key);
        let live = 'Unbound';
        if (binding) {
          const state = value === null ? 'disconnected' : `${Math.round(value * 100)}%`;
          live = `${binding.name} · ${binding.kind} ${binding.channel + 1} · ${state}`;
        }
        if (row.live.textContent !== live) row.live.textContent = live;
        const action = capture?.key === key ? 'Capture' : binding ? 'Rebind' : 'Bind';
        if (row.bindButton.textContent !== action) {
          row.bindButton.textContent = action;
          row.bindButton.setAttribute('aria-label', `${action} ${row.label}`);
        }
        const restore = profile[key] && Object.hasOwn(bindings, key);
        const reset = restore ? 'Restore' : 'Clear';
        if (row.resetButton.textContent !== reset) {
          row.resetButton.textContent = reset;
          row.resetButton.setAttribute('aria-label', restore ? `Restore automatic ${row.label}` : `Clear ${row.label}`);
        }
        row.resetButton.hidden = !binding && !restore;
      }
    }

    function readShifter(state, pressed, mayShift, followLever, available) {
      const lever = readLever(pressed);
      const shared = sharesShifters();
      const edges = [];
      for (const [key] of SEQUENTIAL) {
        if ((!shared && mode !== 'sequential') || !deviceFor(devices, bindingFor(key))) {
          state.armed.delete(key); state.held.delete(key);
        } else if (!pressed.includes(key)) {
          state.armed.add(key); state.held.delete(key);
        } else if (state.armed.has(key) && !state.held.has(key)) {
          if (mayShift) edges.push(key);
          state.held.add(key);
        }
      }
      let shift = edges.length === 1 ? (edges[0] === 'up' ? 1 : -1) : 0;
      if (shared && followLever) {
        // A lever left in gear stays down electrically. Moving it into a gear takes control back from the paddles.
        if (lever && lever !== state.lastLever) {
          state.source = 'h';
          shift = 0;
        } else if (shift || !available.h) state.source = 'sequential';
        if (lever !== null) state.lastLever = lever;
      }
      const preferred = shared ? state.source : mode;
      const gearbox = available[preferred] ? preferred : shared && available.sequential ? 'sequential' : 'off';
      const gear = gearbox === 'h' && mayShift ? lever ?? undefined : undefined;
      return { shift, gear, gearbox };
    }

    function bindingStatus(key, value) {
      if (value !== null) return '';
      return bindingFor(key) ? 'Disconnected' : 'Unbound';
    }

    function updateTester(axes, wheelAngle, readings, selection, focused, forwardGears) {
      setText(testDevices, deviceStatus());
      testFocus.hidden = focused;
      testReadings.hidden = !devices.length;
      if (!devices.length) return;

      for (const [key, { fill, reading }] of testAxes) {
        const value = axes[key];
        const percent = Math.round(Math.abs(value ?? 0) * 100);
        const steer = key === 'steer';
        const degrees = steer && focused ? Math.round(Math.abs(wheelAngle ?? 0) * 1800 / Math.PI) / 10 : 0;
        const label = steer
          ? (degrees ? `${degrees}° ${wheelAngle > 0 ? 'left' : 'right'} · ${percent}%` : 'Centered')
          : `${percent}%`;
        setText(reading, bindingStatus(key, value) || label);
        fill.style.setProperty('--start', steer ? `${value > 0 ? 50 - percent / 2 : 50}%` : '0%');
        fill.style.setProperty('--level', `${steer ? percent / 2 : percent}%`);
      }

      if (selection.gear !== undefined) test.gear = selection.gear <= forwardGears ? selection.gear : 0;
      else if (selection.shift) test.gear = clamp(test.gear + selection.shift, -1, forwardGears);
      setText(testGear, selection.gearbox === 'off' ? '—' : gearName(test.gear));
      setText(testSource, selection.gearbox === 'h' ? 'H-pattern lever' : selection.gearbox === 'sequential' ? 'Paddles / sequential' : 'Off');
      const gearInputs = GEARS.map(([key]) => key);
      const lever = readLever(gearInputs.filter((key) => readings[key] >= 0.6));
      const leverStatus = gearInputs.some((key) => readings[key] !== null) ? (lever === null ? 'Multiple gears' : gearName(lever))
        : gearInputs.some((key) => bindingFor(key)) ? 'Disconnected' : 'Unbound';
      setText(testLever, leverStatus);

      for (const [key, label] of TEST_BUTTONS) {
        const pressed = focused && readings[key] >= 0.6;
        const state = bindingStatus(key, readings[key]) || (pressed ? 'Pressed' : 'Ready');
        setText(testButtons[key], `${label} · ${state}`);
        testButtons[key].classList.toggle('active', pressed);
      }

      if (testRaw.open) {
        const raw = devices.map((pad) => {
          const axes = pad.axes.map((value, i) => `${i + 1} ${value.toFixed(2)}`).join('  ·  ');
          const buttons = pad.buttons.flatMap((button, i) => buttonValue(button) >= 0.6 ? [i + 1] : []);
          return `${padName(pad)}\nAxes · ${axes || 'none'}\nPressed buttons · ${buttons.join(', ') || 'none'}`;
        });
        setText(testRawData, raw.join('\n\n'));
      }
    }

    return {
      get capturing() { return !!capture; },
      takeSequentialControl() {
        if (!sharesShifters()) return false;
        shifter.source = 'sequential';
        return true;
      },
      poll(pads, { setup, testing, driving, focused, actions, currentGear, forwardGears }) {
        devices = Array.from(pads || []).filter((pad) => pad?.connected);
        updateProfile();
        if (setup) updatePanel();
        else if (capture) stopCapture();
        const axes = Object.fromEntries(AXES.map(([key]) => [key, valueFor(key)]));
        // The cockpit follows the calibrated rim, including fine movement inside the road-wheel deadzone.
        const wheelAngle = Number.isFinite(axes.steer) ? (axes.steer * +rotation.value * Math.PI / 360 || 0) : null;
        const readingKeys = testing ? TEST_INPUT_KEYS : inputKeys;
        const readings = Object.fromEntries(readingKeys.map((key) => [key, valueFor(key)]));
        const used = new Set(profilePad ? [profilePad] : []);
        for (const key of activeKeys) {
          const value = Object.hasOwn(axes, key) ? axes[key] : readings[key];
          if (Number.isFinite(value)) used.add(deviceFor(devices, bindingFor(key)));
        }
        const pressed = shiftKeys.filter((key) => readings[key] >= 0.6);
        const available = {
          sequential: SEQUENTIAL.some(([key]) => Number.isFinite(readings[key])),
          h: GEARS.some(([key]) => Number.isFinite(readings[key])),
        };
        const selection = readShifter(shifter, pressed, driving && focused && !capture, !testing && !capture, available);
        const actionsPressed = [];
        for (const key of ACTION_KEYS) {
          const pressed = readings[key] >= 0.6;
          if (pressed && !heldActions.has(key) && actions && focused && !capture) actionsPressed.push(key);
          if (pressed) heldActions.add(key);
          else heldActions.delete(key);
        }
        if (!focused) for (const key of Object.keys(axes)) if (axes[key] !== null) axes[key] = 0;
        if (axes.steer !== null && Math.abs(axes.steer) < 0.005) axes.steer = 0;
        for (const key of ['gas', 'brake', 'clutch', 'handbrake']) if (axes[key] !== null) axes[key] = clamp((axes[key] - 0.02) / 0.98, 0, 1);
        if (testing) {
          if (!test) test = { shifter: makeShifter(shifter.source), gear: currentGear };
          const preview = readShifter(test.shifter, pressed, focused, focused, available);
          updateTester(axes, wheelAngle, readings, preview, focused, forwardGears);
        } else test = null;
        const feedbackSteer = profilePad && deviceFor(devices, bindingFor('steer')) === profilePad ? axes.steer : null;
        return { ...axes, ...selection, used: [...used], actionsPressed, wheelAngle, feedbackSteer, profileName: profilePad ? G923_NAME : null };
      },
    };
  };
})(window.BD);
