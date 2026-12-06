package main

import (
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestWheelCommandLimits(t *testing.T) {
	now := time.Now()
	for _, tc := range []struct {
		action string
		input  float64
		force  int32
		until  time.Time
		ok     bool
	}{
		{"drive", 2, 6500, now.Add(commandLifetime), true},
		{"drive", -2, -6500, now.Add(commandLifetime), true},
		{"drive", 0, 0, now.Add(commandLifetime), true},
		{"test", 2, 1200, now.Add(testLifetime), true},
		{"stop", 2, 0, time.Time{}, true},
		{"drive", math.NaN(), 0, time.Time{}, false},
		{"unknown", 1, 0, time.Time{}, false},
	} {
		got, ok := parseWheelCommand(tc.action, tc.input, now)
		if ok != tc.ok || got.force != tc.force || !got.expires.Equal(tc.until) {
			t.Errorf("%s(%v) = %+v, %v", tc.action, tc.input, got, ok)
		}
	}
}

func TestCrossOriginWheelCommandsRejected(t *testing.T) {
	mux := http.NewServeMux()
	defer installWheelFeedback(mux)()
	request := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:27831/__wheel_feedback", strings.NewReader(`{"action":"test","sequence":1}`))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "https://example.com")
	response := httptest.NewRecorder()
	mux.ServeHTTP(response, request)
	if response.Code != http.StatusForbidden {
		t.Fatalf("foreign origin returned %d, want %d", response.Code, http.StatusForbidden)
	}
}
