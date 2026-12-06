// Run with node tools/sim_controls_check.js. Exercises shifter hotplug without a browser or wheel.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function element() {
  return {
    textContent: '', value: '', dataset: {}, nextElementSibling: {}, classList: { toggle() {} },
    append() {}, setAttribute() {}, querySelectorAll: () => [],
  };
}

const elements = new Map();
const document = {
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  },
  createElement: element,
};
const BD = {};
const source = fs.readFileSync(path.join(__dirname, '..', 'sim-controls.js'), 'utf8');
vm.runInNewContext(source, { window: { BD }, document });

function device(id, index, axes, buttonCount) {
  return {
    id, index, axes, connected: true, mapping: '',
    buttons: Array.from({ length: buttonCount }, () => ({ pressed: false, value: 0 })),
  };
}

function press(pad, channel, pressed) {
  Object.assign(pad.buttons[channel], { pressed, value: Number(pressed) });
}

function simulateShifter(shifter, bindings) {
  const settings = { simShifter: shifter, simBindings: bindings };
  const controls = BD.createSimControls({ get: (key, fallback) => settings[key] ?? fallback, set() {} });
  return (...pads) => controls.poll(pads, {
    setup: false, testing: false, driving: true, focused: true, actions: true, currentGear: 1, forwardGears: 6,
  });
}

const wheel = device('USB Wheel', 1, [0], 0);
const lever = device('USB H shifter', 2, [], 7);
const leverBindings = Object.fromEntries([-1, 1, 2, 3, 4, 5, 6].map((gear, channel) => [
  'gear' + gear, { id: lever.id, index: lever.index, kind: 'button', channel, rest: 0, end: 1 },
]));
const steer = { id: wheel.id, index: wheel.index, kind: 'axis', channel: 0, rest: 0, end: -1, right: 1 };
const manual = simulateShifter('h', { steer, ...leverBindings });
press(lever, 1, true);
assert.equal(manual(wheel, lever).gear, 1);
press(lever, 2, true);
assert.equal(manual(wheel, lever).gear, undefined, 'overlapping gates preserve the selected gear');
press(lever, 1, false);
press(lever, 2, false);
assert.equal(manual(wheel, lever).gear, 0);
wheel.axes[0] = -0.4;
const disconnected = manual(wheel);
assert.equal(disconnected.steer, 0.4);
assert.equal(disconnected.gearbox, 'off');
assert.equal(disconnected.gear, undefined, 'a disconnected shifter does not select neutral');
assert.equal(manual(wheel, lever).gear, 0);

const g923 = device('G923 Racing Wheel for Xbox One and PC (Vendor: 046d Product: c26e)', 0, [0, 1, 1, 0, 0, 1], 23);
const combined = simulateShifter('auto', leverBindings);
combined(g923, lever);
press(lever, 1, true);
assert.equal(combined(g923, lever).gear, 1);
assert.equal(combined(g923).gearbox, 'sequential');
press(g923, 4, true);
assert.equal(combined(g923).shift, 1);
assert.equal(combined(g923).shift, 0, 'holding the paddle shifts once');
press(g923, 4, false);
press(lever, 1, false);
assert.equal(combined(g923, lever).gearbox, 'sequential');
press(lever, 2, true);
assert.equal(combined(g923, lever).gear, 2);

const gamepad = device('Standard gamepad', 3, [], 2);
const shiftUp = { id: gamepad.id, index: gamepad.index, kind: 'button', channel: 1, rest: 0, end: 1 };
const withOptionalPaddle = simulateShifter('off', { up: shiftUp });
assert.equal(withOptionalPaddle(gamepad).used.length, 0, 'turning off the shifter releases its gamepad');
assert.equal(simulateShifter('sequential', { up: shiftUp })(gamepad).used[0], gamepad);

const duplicateEndpoint = { ...shiftUp, end: 0 };
const badWheel = { ...steer, right: undefined };
const invalid = simulateShifter('sequential', { steer: badWheel, up: duplicateEndpoint })(gamepad, wheel);
assert.equal(invalid.steer, null, 'an incomplete saved range cannot produce infinite or NaN steering');
assert.equal(invalid.gearbox, 'off');
assert.equal(invalid.used.length, 0);

const customGas = { id: g923.id, index: g923.index, kind: 'axis', channel: 1, rest: 1, end: -0.8 };
const recalibrated = simulateShifter('off', { gas: customGas });
g923.axes[1] = 0;
assert.equal(recalibrated(g923).gas, 0, 'Chromium’s zeroed axes cannot engage a recalibrated G923 pedal');
g923.axes[1] = 1;
assert.equal(recalibrated(g923).gas, 0);
g923.axes[1] = -0.8;
assert.equal(recalibrated(g923).gas, 1, 'release arms the calibrated pedal');
recalibrated();
g923.axes[1] = 0;
assert.equal(recalibrated(g923).gas, 0, 'reconnect requires a fresh pedal release');
console.log('Sim controls check passed.');
