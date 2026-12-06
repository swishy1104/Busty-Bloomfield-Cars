# Bloomfield Drift changelog

## 0.42.13

### Sim racing

- Added automatic binding for the Xbox/PC Logitech G923 on Windows and manual calibration for separate wheels, pedals and shifters.
- Added a live input tester for steering travel, pedals, gear selection and wheel buttons. Individual G923 bindings can be restored after calibration.
- Added Windows DirectInput force feedback for the Xbox/PC G923, with adjustable strength, centering and damping. Centering works at a standstill.
- Fixed paddle and H-pattern handoff, shifter disconnects, pedal reconnection and controller input after focus changes. Force feedback recovers when an output request stalls.
- Cars roll naturally on slopes in neutral or with the clutch depressed. Free-revving in the Drift build leaves the car's heading steady.

### Cockpit and races

- Added a first-person cockpit with a steering wheel that mirrors calibrated steering. Camera selection, field of view and seat position are saved.
- Races record checkpoint splits and display pace against the fastest saved split run for that route. The finish screen shows checkpoint times, and the race ghost can be hidden in Options.
- Fixed countdowns on race restart, checkpoint display, minute rollover, final-corner drift scoring, and navigation between the pause menu, map and course editor.

### Free roam and golf

- Photo mode has its own camera and keeps driving, walking and golf shortcuts from interrupting it.
- Parked cars stay in place while the player walks. Tight spaces with blocked exit points keep the player in the car.
- Saved golf rounds resume at the correct hole and preserve water penalties. Finished scorecards use the same net score as round history.
