# Bloomfield Drift

An open-world drifting game set in the real town of Bloomfield, Indiana, built in the browser with three.js from real data:
OpenStreetMap / Overture streets and 1,752 building footprints, USGS lidar terrain, roofs and trees, hand-modelled landmark
buildings, the roads out to IN-157 and the Linton Taco Bell, and half a mile south of town. Seven cars on a four-wheel
tyre-model physics engine, eight race presets, drift scoring, keyboard, touch and gamepad controls.

See the [changelog](CHANGELOG.md) for updates.

## Play it

**Easiest: the installer.** Download `Bloomfield-Drift-Setup.exe` (Windows) or `Bloomfield-Drift-mac.zip` (macOS) from the
[Releases](../../releases) page. The installer is not code-signed, so Windows shows "Windows protected your PC" the first
time: click *More info* then *Run anyway*. On a Mac, right-click the app and choose *Open* the first time.

**From the source.** The game must be served over HTTP (opening `index.html` straight from the disk blocks the terrain
data). Any static server works:

```bash
git clone https://github.com/swishy1104/Busty-Bloomfield-Cars.git
cd Busty-Bloomfield-Cars
python3 -m http.server 8000
```

then open http://localhost:8000/ in Chrome, Edge or Firefox. Or `npx serve .` if you have Node.

## Controls

Keyboard: W/S or arrows gas and brake, A/D steer, Space handbrake, Left Shift/Q shift (manual gearbox), E exit or enter the car,
C camera, R reset, Esc menu.
Gamepad: left stick steer, triggers gas and brake, A handbrake, bumpers shift, Y camera, B reset, Start pause. A pad with a
layout the browser does not know is set up once in Options > Controller > Set up buttons.

Sim racing: open **Options > Sim racing > Set up wheel, pedals and shifter**. Move a control on each connected device so it appears in the list.
Center the wheel, release the pedals and leave the shifter in neutral. Click **Bind** next to each control and follow the calibration prompts.
Choose **H-pattern** to bind individual gears and reverse, or **Sequential** to bind up and down. With a shifter bound, the brake stays a brake in reverse.
Sequential goes from first to neutral to reverse as you shift down. Windows device support depends on what the desktop app's browser exposes through the Gamepad API.

Open **Options > Sim racing > Live input tester** to see steering, pedals, shifters, camera and pause buttons, and raw device inputs while your car stays parked.

Cycle to **Cockpit** with C, gamepad Y, or the touch CAM button. The wheel follows calibrated sim steering at the **Wheel rotation**
range in Sim racing setup. Set that range to match your wheel software if you use a setting other than 900°.
**Options > Driving camera** saves your preferred camera and lets you adjust cockpit field of view and seat position.

The Xbox/PC Logitech G923 binds automatically in Windows when Logitech G HUB has put the wheel in PC mode. In the game window,
press a wheel button to activate it. The preset binds the wheel, all three pedals, the paddles and the A button for handbrake.
The wheel's Y button cycles cameras and Menu pauses or resumes driving.
Use **Restore** beside a changed control to recover its automatic G923 binding.
If a pedal stays at zero, press it and let it return to its resting position once.
With the shifter set to **Auto** or **H-pattern**, either G923 paddle switches to sequential shifting. Moving the Driving Force Shifter into a gear gives the lever control again.

In the Windows desktop game, **Options > Sim racing > Force feedback** controls steering force for the Xbox/PC G923. Use
**Test pulse** while holding the wheel, then enable steering force and tune strength, centering and damping. Centering adds pullback
at a standstill. While driving, the force also follows front-tire load and slip through Windows DirectInput. Steering force is off by default.

Races record checkpoint times on completed runs. After your first timed run with splits, the race HUD shows your pace at each checkpoint against the fastest saved split run on that route. **Checkpoint times** on the finish screen shows each split, the running total, and the time gained or lost.
Use **Options > Race ghost** to show or hide the best-run car.

## Building the desktop packages

See [desktop/README.md](desktop/README.md).

## Data credits

Streets and building footprints © OpenStreetMap contributors, via Overture Maps (ODbL). Terrain, roof heights and shapes,
pavement and trees: USGS 3DEP lidar survey of Indiana, 2017 (public domain). Fields and woods beyond town: © ESA WorldCover
2021 (CC BY 4.0). Wall colours, windows and signs are stylized.
