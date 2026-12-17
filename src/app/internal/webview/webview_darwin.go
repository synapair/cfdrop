//go:build darwin && cgo

package webview

/*
#cgo darwin CFLAGS: -fobjc-arc -Wno-nullability-completeness
#cgo darwin LDFLAGS: -framework Cocoa -framework WebKit

#include <stdlib.h>

void cfdrop_run(const char* title, const char* url, int w, int h, int minW, int minH);
void cfdrop_focus(void);
void cfdrop_eval_js(const char* script);
char* cfdrop_pick_files(void);
void cfdrop_copy_text(const char* text);
int cfdrop_open_external(const char* urlStr);
void cfdrop_quit(void);
*/
import "C"
import (
	"errors"
	"strings"
	"sync"
	"unsafe"
)

var (
	callbackMu         sync.RWMutex
	activeOnFiles      func([]string)
	activeOnDragChange func(bool)
)

//export goOnFilesDropped
func goOnFilesDropped(joinedPaths *C.char) {
	if joinedPaths == nil {
		return
	}
	raw := C.GoString(joinedPaths)
	var paths []string
	for _, line := range strings.Split(raw, "\n") {
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			paths = append(paths, trimmed)
		}
	}
	if len(paths) == 0 {
		return
	}
	callbackMu.RLock()
	fn := activeOnFiles
	callbackMu.RUnlock()
	if fn != nil {
		fn(paths)
	}
}

//export goOnDragStateChanged
func goOnDragStateChanged(active C.int) {
	callbackMu.RLock()
	fn := activeOnDragChange
	callbackMu.RUnlock()
	if fn != nil {
		fn(active != 0)
	}
}

type darwinWebView struct {
	opts Options
}

func New(opts Options) (Handle, error) {
	if opts.Title == "" {
		opts.Title = "cfdrop"
	}
	if opts.Width <= 0 {
		opts.Width = 1140
	}
	if opts.Height <= 0 {
		opts.Height = 780
	}
	if opts.MinWidth <= 0 {
		opts.MinWidth = 780
	}
	if opts.MinHeight <= 0 {
		opts.MinHeight = 600
	}

	callbackMu.Lock()
	activeOnFiles = opts.OnFilesDropped
	activeOnDragChange = opts.OnDragStateChanged
	callbackMu.Unlock()

	return &darwinWebView{opts: opts}, nil
}

func (d *darwinWebView) Run() error {
	cTitle := C.CString(d.opts.Title)
	cURL := C.CString(d.opts.URL)
	defer C.free(unsafe.Pointer(cTitle))
	defer C.free(unsafe.Pointer(cURL))

	C.cfdrop_run(
		cTitle,
		cURL,
		C.int(d.opts.Width),
		C.int(d.opts.Height),
		C.int(d.opts.MinWidth),
		C.int(d.opts.MinHeight),
	)
	return nil
}

func (d *darwinWebView) Focus() {
	C.cfdrop_focus()
}

func (d *darwinWebView) EvalJS(script string) {
	cScript := C.CString(script)
	defer C.free(unsafe.Pointer(cScript))
	C.cfdrop_eval_js(cScript)
}

func (d *darwinWebView) PickFiles() ([]string, error) {
	res := C.cfdrop_pick_files()
	if res == nil {
		return []string{}, nil
	}
	defer C.free(unsafe.Pointer(res))
	raw := C.GoString(res)
	var out []string
	for _, line := range strings.Split(raw, "\n") {
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out, nil
}

func (d *darwinWebView) CopyText(text string) error {
	cText := C.CString(text)
	defer C.free(unsafe.Pointer(cText))
	C.cfdrop_copy_text(cText)
	return nil
}

func (d *darwinWebView) OpenExternal(rawURL string) error {
	cURL := C.CString(rawURL)
	defer C.free(unsafe.Pointer(cURL))
	if C.cfdrop_open_external(cURL) == 0 {
		return errors.New("failed to open external URL")
	}
	return nil
}

func (d *darwinWebView) Quit() {
	C.cfdrop_quit()
}
