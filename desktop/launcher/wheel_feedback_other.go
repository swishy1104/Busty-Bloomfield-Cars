//go:build !windows

package main

import "net/http"

const wheelFeedbackScript = ""

func installWheelFeedback(_ *http.ServeMux) func() { return func() {} }
