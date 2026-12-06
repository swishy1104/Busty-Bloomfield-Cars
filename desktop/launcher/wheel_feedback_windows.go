package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"mime"
	"net/http"
	"runtime"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

const wheelFeedbackScript = `<script>window.BD_WHEEL_FEEDBACK = true;</script>`

const (
	forceUnits       = 10000 // DI_FFNOMINALMAX
	forceLimit       = 0.65
	commandLifetime  = 180 * time.Millisecond
	testLifetime     = 350 * time.Millisecond
	effectDurationUS = 150000
)

type wheelCommand struct {
	force    int32
	expires  time.Time
	sequence float64
}

func parseWheelCommand(action string, force float64, now time.Time) (wheelCommand, bool) {
	switch action {
	case "drive":
		if math.IsNaN(force) || math.IsInf(force, 0) {
			return wheelCommand{}, false
		}
		return wheelCommand{force: int32(math.Round(forceUnits * math.Max(-forceLimit, math.Min(forceLimit, force)))), expires: now.Add(commandLifetime)}, true
	case "test":
		return wheelCommand{force: 1200, expires: now.Add(testLifetime)}, true
	case "stop":
		return wheelCommand{}, true
	default:
		return wheelCommand{}, false
	}
}

func installWheelFeedback(mux *http.ServeMux) func() {
	host := fmt.Sprintf("127.0.0.1:%d", port)
	origin := "http://" + host
	var latest atomic.Pointer[wheelCommand]
	var status atomic.Value
	status.Store("Ready to test")
	mux.HandleFunc("/__wheel_feedback", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if r.Host != host || r.Header.Get("Origin") != origin || r.Method != http.MethodPost || media != "application/json" {
			http.Error(w, "Same-origin JSON required", http.StatusForbidden)
			return
		}
		var input struct {
			Action   string  `json:"action"`
			Force    float64 `json:"force"`
			Sequence float64 `json:"sequence"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 512)).Decode(&input); err != nil {
			http.Error(w, "Invalid command", http.StatusBadRequest)
			return
		}
		if input.Action != "status" {
			command, ok := parseWheelCommand(input.Action, input.Force, time.Now())
			if !ok || !(input.Sequence > 0) {
				http.Error(w, "Invalid command", http.StatusBadRequest)
				return
			}
			command.sequence = input.Sequence
			for {
				previous := latest.Load()
				// A delayed drive update must not override a more recent stop on pause or blur.
				if (previous != nil && previous.sequence >= command.sequence) || latest.CompareAndSwap(previous, &command) {
					break
				}
			}
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(struct {
			Status string `json:"status"`
		}{status.Load().(string)})
	})

	stop, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		var wheel *directInputWheel
		defer func() {
			if wheel != nil {
				wheel.close()
			}
		}()
		var retry time.Time
		ticker := time.NewTicker(25 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-stop:
				return
			case now := <-ticker.C:
				command := latest.Load()
				if command == nil || !now.Before(command.expires) || !gameWindowFocused() {
					if wheel != nil {
						wheel.close()
						wheel = nil
					}
					continue
				}
				if wheel == nil && now.Before(retry) {
					continue
				}
				var err error
				if wheel == nil {
					wheel, err = openDirectInputWheel()
				}
				if err == nil {
					current := latest.Load()
					if current == nil || !time.Now().Before(current.expires) || !gameWindowFocused() {
						wheel.close()
						wheel = nil
						continue
					}
					err = wheel.setForce(current.force)
				}
				if err != nil {
					if wheel != nil {
						wheel.close()
						wheel = nil
					}
					status.Store(err.Error())
					retry = now.Add(time.Second)
				} else {
					status.Store("G923 force feedback connected")
				}
			}
		}
	}()
	return func() { close(stop); <-done }
}

var (
	user32              = syscall.NewLazyDLL("user32.dll")
	kernel32            = syscall.NewLazyDLL("kernel32.dll")
	directInputCreate   = syscall.NewLazyDLL("dinput8.dll").NewProc("DirectInput8Create")
	getModuleHandle     = kernel32.NewProc("GetModuleHandleW")
	createWindow        = user32.NewProc("CreateWindowExW")
	destroyWindow       = user32.NewProc("DestroyWindow")
	getForegroundWindow = user32.NewProc("GetForegroundWindow")
	getWindowText       = user32.NewProc("GetWindowTextW")
	directInput8W       = syscall.GUID{Data1: 0xbf798031, Data2: 0x483a, Data3: 0x4da2, Data4: [8]byte{0xaa, 0x99, 0x5d, 0x64, 0xed, 0x36, 0x97, 0x00}}
	xAxisGUID           = syscall.GUID{Data1: 0xa36d02e0, Data2: 0xc9f3, Data3: 0x11cf, Data4: [8]byte{0xbf, 0xc7, 0x44, 0x45, 0x53, 0x54, 0x00, 0x00}}
	constantForceGUID   = syscall.GUID{Data1: 0x13541c20, Data2: 0x8e33, Data3: 0x11d0, Data4: [8]byte{0x9a, 0xd0, 0x00, 0xa0, 0xc9, 0xa0, 0x6e, 0x35}}
	findG923            = syscall.NewCallback(matchG923)
)

func gameWindowFocused() bool {
	hwnd, _, _ := getForegroundWindow.Call()
	var title [120]uint16
	getWindowText.Call(hwnd, uintptr(unsafe.Pointer(&title[0])), uintptr(len(title)))
	name := syscall.UTF16ToString(title[:])
	return name == "Bloomfield Drift" || strings.HasPrefix(name, "Bloomfield Drift - ")
}

type directInputObject struct{ methods *[32]uintptr }

//go:uintptrescapes
func (obj *directInputObject) call(slot int, args ...uintptr) uintptr {
	result, _, _ := syscall.SyscallN(obj.methods[slot], append([]uintptr{uintptr(unsafe.Pointer(obj))}, args...)...)
	return result
}

func directInputError(action string, result uintptr) error {
	if int32(result) < 0 {
		return fmt.Errorf("G923 %s failed (0x%08X)", action, uint32(result))
	}
	return nil
}

type directInputDeviceInfo struct {
	size     uint32
	instance syscall.GUID
	product  syscall.GUID
}

func matchG923(info *directInputDeviceInfo, id *syscall.GUID) uintptr {
	if info.product.Data1 == 0xc26e046d { // VID 046D, PID C26E (Xbox/PC in G HUB's PC mode)
		*id = info.instance
		return 0 // DIENUM_STOP
	}
	return 1 // DIENUM_CONTINUE
}

type directInputObjectFormat struct {
	guid                *syscall.GUID
	offset, kind, flags uint32
}

type directInputFormat struct {
	size, objectSize, flags, dataSize, count uint32
	objects                                  *directInputObjectFormat
}

type directInputProperty struct {
	size, headerSize, object, how, value uint32
}

type directInputEffect struct {
	size, flags, duration, samplePeriod, gain, trigger, triggerRepeat, axesCount uint32
	axes                                                                         *uint32
	direction                                                                    *int32
	envelope                                                                     unsafe.Pointer
	parameterSize                                                                uint32
	parameters                                                                   *int32
	startDelay                                                                   uint32
}

type directInputWheel struct {
	input, device, effect *directInputObject
	window                uintptr
	previousAutocenter    uint32
	restoreAutocenter     bool
	playing               bool
	axis                  uint32
	direction, force      int32
}

func openDirectInputWheel() (_ *directInputWheel, err error) {
	wheel := &directInputWheel{}
	defer func() {
		if err != nil {
			wheel.close()
		}
	}()
	module, _, _ := getModuleHandle.Call(0)
	result, _, _ := directInputCreate.Call(module, 0x0800, uintptr(unsafe.Pointer(&directInput8W)), uintptr(unsafe.Pointer(&wheel.input)), 0)
	if err = directInputError("DirectInput initialization", result); err != nil {
		return nil, err
	}
	var id syscall.GUID
	// IDirectInput8::EnumDevices with DI8DEVCLASS_GAMECTRL and attached force-feedback devices only.
	if err = directInputError("device scan", wheel.input.call(4, 4, findG923, uintptr(unsafe.Pointer(&id)), 0x101)); err != nil {
		return nil, err
	}
	if id == (syscall.GUID{}) {
		return nil, errors.New("G923 force feedback device unavailable. Check Logitech G HUB.")
	}
	if err = directInputError("device initialization", wheel.input.call(3, uintptr(unsafe.Pointer(&id)), uintptr(unsafe.Pointer(&wheel.device)), 0)); err != nil {
		return nil, err
	}
	class, _ := syscall.UTF16PtrFromString("STATIC")
	wheel.window, _, err = createWindow.Call(0, uintptr(unsafe.Pointer(class)), 0, 0x80000000, 0, 0, 1, 1, 0, 0, module, 0)
	if wheel.window == 0 {
		return nil, fmt.Errorf("G923 control window: %w", err)
	}
	// SetDataFormat needs only the X axis, used at byte offset zero by the effect.
	object := directInputObjectFormat{guid: &xAxisGUID, kind: 0x00ffff02} // DIDFT_ABSAXIS | DIDFT_ANYINSTANCE
	format := directInputFormat{objectSize: uint32(unsafe.Sizeof(object)), flags: 1, dataSize: 4, count: 1, objects: &object}
	format.size = uint32(unsafe.Sizeof(format))
	if err = directInputError("steering axis setup", wheel.device.call(11, uintptr(unsafe.Pointer(&format)))); err != nil {
		return nil, err
	}
	// Exclusive background mode controls the motor through our own hidden window; foreground gating is separate.
	if err = directInputError("cooperative mode", wheel.device.call(13, wheel.window, 0x9)); err != nil {
		return nil, err
	}
	center := directInputProperty{size: 20, headerSize: 16}
	if directInputError("autocenter query", wheel.device.call(5, 9, uintptr(unsafe.Pointer(&center)))) == nil {
		wheel.previousAutocenter = center.value
		center.value = 0
		wheel.restoreAutocenter = directInputError("autocenter", wheel.device.call(6, 9, uintptr(unsafe.Pointer(&center)))) == nil
	}
	if err = directInputError("acquire", wheel.device.call(7)); err != nil {
		return nil, err
	}
	// Single-axis Cartesian effects use a zero direction. The signed magnitude sets polarity.
	effect := directInputEffect{
		flags: 0x12, duration: effectDurationUS, gain: forceUnits, trigger: ^uint32(0), axesCount: 1,
		axes: &wheel.axis, direction: &wheel.direction, parameterSize: 4, parameters: &wheel.force,
	}
	effect.size = uint32(unsafe.Sizeof(effect))
	if err = directInputError("constant force setup", wheel.device.call(18, uintptr(unsafe.Pointer(&constantForceGUID)), uintptr(unsafe.Pointer(&effect)), uintptr(unsafe.Pointer(&wheel.effect)), 0)); err != nil {
		return nil, err
	}
	return wheel, nil
}

func (wheel *directInputWheel) setForce(force int32) error {
	if force == 0 {
		if !wheel.playing {
			return nil
		}
		wheel.playing = false
		return directInputError("stop", wheel.effect.call(8))
	}
	wheel.force = force
	effect := directInputEffect{parameterSize: 4, parameters: &wheel.force}
	effect.size = uint32(unsafe.Sizeof(effect))
	wheel.playing = true
	// DIEP_TYPESPECIFICPARAMS | DIEP_START renews the short effect even if the next update never arrives.
	return directInputError("effect update", wheel.effect.call(6, uintptr(unsafe.Pointer(&effect)), 0x20000100))
}

func (wheel *directInputWheel) close() {
	if wheel.effect != nil {
		wheel.effect.call(8)
		wheel.effect.call(2)
	}
	if wheel.device != nil {
		wheel.device.call(8)
		if wheel.restoreAutocenter {
			center := directInputProperty{size: 20, headerSize: 16, value: wheel.previousAutocenter}
			wheel.device.call(6, 9, uintptr(unsafe.Pointer(&center)))
		}
		wheel.device.call(2)
	}
	if wheel.window != 0 {
		destroyWindow.Call(wheel.window)
	}
	if wheel.input != nil {
		wheel.input.call(2)
	}
}
