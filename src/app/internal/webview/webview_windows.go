//go:build windows

package webview

import (
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	comdlg32 = syscall.NewLazyDLL("comdlg32.dll")
	ole32    = syscall.NewLazyDLL("ole32.dll")
	dwmapi   = syscall.NewLazyDLL("dwmapi.dll")
	advapi32 = syscall.NewLazyDLL("advapi32.dll")

	procRegisterClassExW     = user32.NewProc("RegisterClassExW")
	procCreateWindowExW      = user32.NewProc("CreateWindowExW")
	procShowWindow           = user32.NewProc("ShowWindow")
	procUpdateWindow         = user32.NewProc("UpdateWindow")
	procGetMessageW          = user32.NewProc("GetMessageW")
	procTranslateMessage     = user32.NewProc("TranslateMessage")
	procDispatchMessageW     = user32.NewProc("DispatchMessageW")
	procPostQuitMessage      = user32.NewProc("PostQuitMessage")
	procDefWindowProcW       = user32.NewProc("DefWindowProcW")
	procPostMessageW         = user32.NewProc("PostMessageW")
	procSetForegroundWindow  = user32.NewProc("SetForegroundWindow")
	procGetClientRect        = user32.NewProc("GetClientRect")
	procLoadCursorW          = user32.NewProc("LoadCursorW")
	procOpenClipboard        = user32.NewProc("OpenClipboard")
	procCloseClipboard       = user32.NewProc("CloseClipboard")
	procEmptyClipboard       = user32.NewProc("EmptyClipboard")
	procSetClipboardData     = user32.NewProc("SetClipboardData")
	procSetProcessDpiAware   = user32.NewProc("SetProcessDpiAwarenessContext")
	procGetSystemMetrics     = user32.NewProc("GetSystemMetrics")
	procGetModuleHandleW     = kernel32.NewProc("GetModuleHandleW")
	procGlobalAlloc          = kernel32.NewProc("GlobalAlloc")
	procGlobalLock           = kernel32.NewProc("GlobalLock")
	procGlobalUnlock         = kernel32.NewProc("GlobalUnlock")
	procDragAcceptFiles      = shell32.NewProc("DragAcceptFiles")
	procDragQueryFileW       = shell32.NewProc("DragQueryFileW")
	procDragFinish           = shell32.NewProc("DragFinish")
	procShellExecuteW        = shell32.NewProc("ShellExecuteW")
	procGetOpenFileNameW     = comdlg32.NewProc("GetOpenFileNameW")
	procCoInitializeEx       = ole32.NewProc("CoInitializeEx")
	procDwmSetWindowAttr     = dwmapi.NewProc("DwmSetWindowAttribute")
	procRegOpenKeyExW        = advapi32.NewProc("RegOpenKeyExW")
	procRegQueryValueExW     = advapi32.NewProc("RegQueryValueExW")
	procRegCloseKey          = advapi32.NewProc("RegCloseKey")
)

const (
	wsOverlappedWindow = 0x00CF0000
	wsExAcceptFiles    = 0x00000010
	swShow             = 5
	swRestore          = 9
	wmDestroy          = 0x0002
	wmSize             = 0x0005
	wmClose            = 0x0010
	wmAppFocus         = 0x8001
	wmAppQuit          = 0x8002
	wmDropFiles        = 0x0233
	wmGetMinMaxInfo    = 0x0024
	cfUnicodeText      = 13
	gmemMoveable       = 0x0002
	ofnAllowMultiSel   = 0x00000200
	ofnExplorer        = 0x00080000
	ofnFileMustExist   = 0x00001000
	hkeyLocalMachine   = 0x80000002
	hkeyCurrentUser    = 0x80000001
	keyRead            = 0x20019
)

type wndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type rect struct {
	left, top, right, bottom int32
}

type point struct {
	x, y int32
}

type msg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      point
}

type minMaxInfo struct {
	ptReserved     point
	ptMaxSize      point
	ptMaxPosition  point
	ptMinTrackSize point
	ptMaxTrackSize point
}

type openFileNameW struct {
	lStructSize       uint32
	hwndOwner         uintptr
	hInstance         uintptr
	lpstrFilter       *uint16
	lpstrCustomFilter *uint16
	nMaxCustFilter    uint32
	nFilterIndex      uint32
	lpstrFile         *uint16
	nMaxFile          uint32
	lpstrFileTitle    *uint16
	nMaxFileTitle     uint32
	lpstrInitialDir   *uint16
	lpstrTitle        *uint16
	flags             uint32
	nFileOffset       uint16
	nFileExtension    uint16
	lpstrDefExt       *uint16
	lCustData         uintptr
	lpfnHook          uintptr
	lpTemplateName    *uint16
	pvReserved        uintptr
	dwReserved        uint32
	flagsEx           uint32
}

// Minimal COM vtable bindings for ICoreWebView2
type comUnknownVtbl struct {
	QueryInterface uintptr
	AddRef         uintptr
	Release        uintptr
}

type comCallbackVtbl struct {
	comUnknownVtbl
	Invoke uintptr
}

type comCallback struct {
	vtbl *comCallbackVtbl
}

type iCoreWebView2Controller struct {
	vtbl *iCoreWebView2ControllerVtbl
}

type iCoreWebView2ControllerVtbl struct {
	comUnknownVtbl
	GetIsVisible                    uintptr
	PutIsVisible                    uintptr
	GetBounds                       uintptr
	PutBounds                       uintptr
	GetZoomFactor                   uintptr
	PutZoomFactor                   uintptr
	AddZoomFactorChanged            uintptr
	RemoveZoomFactorChanged         uintptr
	SetBoundsAndZoomFactor          uintptr
	MoveFocus                       uintptr
	AddMoveFocusRequested           uintptr
	RemoveMoveFocusRequested        uintptr
	AddGotFocus                     uintptr
	RemoveGotFocus                  uintptr
	AddLostFocus                    uintptr
	RemoveLostFocus                 uintptr
	AddAcceleratorKeyPressed        uintptr
	RemoveAcceleratorKeyPressed     uintptr
	GetParentWindow                 uintptr
	PutParentWindow                 uintptr
	NotifyParentWindowPositionChg   uintptr
	Close                           uintptr
	GetCoreWebView2                 uintptr
}

type iCoreWebView2Environment struct {
	vtbl *iCoreWebView2EnvironmentVtbl
}

type iCoreWebView2EnvironmentVtbl struct {
	comUnknownVtbl
	CreateCoreWebView2Controller     uintptr
	CreateWebResourceResponse        uintptr
	GetBrowserVersionString          uintptr
	AddNewBrowserVersionAvailable    uintptr
	RemoveNewBrowserVersionAvailable uintptr
}

type iCoreWebView2 struct {
	vtbl *iCoreWebView2Vtbl
}

type iCoreWebView2Vtbl struct {
	comUnknownVtbl
	GetSettings        uintptr
	GetSource          uintptr
	Navigate           uintptr
	NavigateToString   uintptr
	AddNavigationStart uintptr
	RemNavigationStart uintptr
	AddContentLoading  uintptr
	RemContentLoading  uintptr
	AddSourceChanged   uintptr
	RemSourceChanged   uintptr
	AddHistoryChanged  uintptr
	RemHistoryChanged  uintptr
	AddNavigationDone  uintptr
	RemNavigationDone  uintptr
	AddFrameNavStart   uintptr
	RemFrameNavStart   uintptr
	AddFrameNavDone    uintptr
	RemFrameNavDone    uintptr
	AddScriptDlgOpen   uintptr
	RemScriptDlgOpen   uintptr
	AddPermissionReq   uintptr
	RemPermissionReq   uintptr
	AddProcessFailed   uintptr
	RemProcessFailed   uintptr
	AddScriptToExec    uintptr
	RemScriptToExec    uintptr
	ExecuteScript      uintptr
}

type windowsWebView struct {
	opts       Options
	mu         sync.Mutex
	hwnd       uintptr
	controller *iCoreWebView2Controller
	webview2   *iCoreWebView2
}

var (
	winInstanceMu sync.Mutex
	winInstance   *windowsWebView
)

func New(opts Options) (Handle, error) {
	if opts.Title == "" {
		opts.Title = "CF Drop"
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
	w := &windowsWebView{opts: opts}
	winInstanceMu.Lock()
	winInstance = w
	winInstanceMu.Unlock()
	return w, nil
}

func readRegistryString(root uintptr, subKey, valName string) string {
	subPtr, _ := syscall.UTF16PtrFromString(subKey)
	valPtr, _ := syscall.UTF16PtrFromString(valName)
	var hKey uintptr
	r0, _, _ := procRegOpenKeyExW.Call(root, uintptr(unsafe.Pointer(subPtr)), 0, keyRead, uintptr(unsafe.Pointer(&hKey)))
	if r0 != 0 {
		return ""
	}
	defer procRegCloseKey.Call(hKey)
	buf := make([]uint16, 512)
	size := uint32(len(buf) * 2)
	r1, _, _ := procRegQueryValueExW.Call(hKey, uintptr(unsafe.Pointer(valPtr)), 0, 0, uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)))
	if r1 != 0 {
		return ""
	}
	return syscall.UTF16ToString(buf)
}

func findWebView2Loader() *syscall.LazyDLL {
	// 1. Prefer WebView2Loader.dll colocated next to executable
	loader := syscall.NewLazyDLL("WebView2Loader.dll")
	if err := loader.Load(); err == nil {
		return loader
	}
	// 2. Locate EmbeddedBrowserWebView.dll via EdgeWebView2 Runtime registry entry
	guid := `{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`
	for _, root := range []uintptr{hkeyLocalMachine, hkeyCurrentUser} {
		for _, path := range []string{
			`SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\` + guid,
			`SOFTWARE\Microsoft\EdgeUpdate\Clients\` + guid,
		} {
			ver := readRegistryString(root, path, "pv")
			if ver != "" {
				arch := "x64"
				if runtime.GOARCH == "arm64" {
					arch = "arm64"
				}
				for _, progBase := range []string{
					`C:\Program Files (x86)\Microsoft\EdgeWebView\Application`,
					`C:\Program Files\Microsoft\EdgeWebView\Application`,
				} {
					dllPath := filepath.Join(progBase, ver, "EBWebView", arch, "EmbeddedBrowserWebView.dll")
					dll := syscall.NewLazyDLL(dllPath)
					if err := dll.Load(); err == nil {
						return dll
					}
				}
			}
		}
	}
	return nil
}

func (w *windowsWebView) resizeWebView() {
	w.mu.Lock()
	ctrl := w.controller
	hwnd := w.hwnd
	w.mu.Unlock()
	if ctrl == nil || hwnd == 0 {
		return
	}
	var r rect
	_, _, _ = procGetClientRect.Call(hwnd, uintptr(unsafe.Pointer(&r)))
	_, _, _ = syscall.SyscallN(
		ctrl.vtbl.PutBounds,
		uintptr(unsafe.Pointer(ctrl)),
		uintptr(r.left), uintptr(r.top), uintptr(r.right), uintptr(r.bottom),
	)
}

func (w *windowsWebView) initWebView2() bool {
	dll := findWebView2Loader()
	if dll == nil {
		return false
	}
	createEnvProc := dll.NewProc("CreateCoreWebView2EnvironmentWithOptions")
	if err := createEnvProc.Find(); err != nil {
		return false
	}

	var ctrlDoneCallback *comCallback
	var envDoneCallback *comCallback

	ctrlDoneVtbl := &comCallbackVtbl{
		comUnknownVtbl: comUnknownVtbl{
			QueryInterface: syscall.NewCallback(func(this, riid, ppv uintptr) uintptr { return 0x80004002 }),
			AddRef:         syscall.NewCallback(func(this uintptr) uintptr { return 1 }),
			Release:        syscall.NewCallback(func(this uintptr) uintptr { return 1 }),
		},
		Invoke: syscall.NewCallback(func(this, errCode, controllerPtr uintptr) uintptr {
			if errCode != 0 || controllerPtr == 0 {
				return 0
			}
			ctrl := (*iCoreWebView2Controller)(unsafe.Pointer(controllerPtr))
			_, _, _ = syscall.SyscallN(ctrl.vtbl.AddRef, controllerPtr)

			var wv2Ptr uintptr
			_, _, _ = syscall.SyscallN(ctrl.vtbl.GetCoreWebView2, controllerPtr, uintptr(unsafe.Pointer(&wv2Ptr)))
			var wv2 *iCoreWebView2
			if wv2Ptr != 0 {
				wv2 = (*iCoreWebView2)(unsafe.Pointer(wv2Ptr))
			}

			w.mu.Lock()
			w.controller = ctrl
			w.webview2 = wv2
			w.mu.Unlock()

			w.resizeWebView()
			if wv2 != nil {
				u16, _ := syscall.UTF16PtrFromString(w.opts.URL)
				_, _, _ = syscall.SyscallN(wv2.vtbl.Navigate, wv2Ptr, uintptr(unsafe.Pointer(u16)))
			}
			return 0
		}),
	}
	ctrlDoneCallback = &comCallback{vtbl: ctrlDoneVtbl}

	envDoneVtbl := &comCallbackVtbl{
		comUnknownVtbl: comUnknownVtbl{
			QueryInterface: syscall.NewCallback(func(this, riid, ppv uintptr) uintptr { return 0x80004002 }),
			AddRef:         syscall.NewCallback(func(this uintptr) uintptr { return 1 }),
			Release:        syscall.NewCallback(func(this uintptr) uintptr { return 1 }),
		},
		Invoke: syscall.NewCallback(func(this, errCode, envPtr uintptr) uintptr {
			if errCode != 0 || envPtr == 0 {
				return 0
			}
			env := (*iCoreWebView2Environment)(unsafe.Pointer(envPtr))
			_, _, _ = syscall.SyscallN(
				env.vtbl.CreateCoreWebView2Controller,
				envPtr,
				w.hwnd,
				uintptr(unsafe.Pointer(ctrlDoneCallback)),
			)
			return 0
		}),
	}
	envDoneCallback = &comCallback{vtbl: envDoneVtbl}

	r0, _, _ := createEnvProc.Call(0, 0, 0, uintptr(unsafe.Pointer(envDoneCallback)))
	return r0 == 0
}

func (w *windowsWebView) Run() error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	_, _, _ = procSetProcessDpiAware.Call(^uintptr(3)) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 (-4)
	_, _, _ = procCoInitializeEx.Call(0, 2)

	hInst, _, _ := procGetModuleHandleW.Call(0)
	className, _ := syscall.UTF16PtrFromString("CfDropNativeWindow")
	titlePtr, _ := syscall.UTF16PtrFromString(w.opts.Title)
	cursor, _, _ := procLoadCursorW.Call(0, 32512) // IDC_ARROW

	wndProc := syscall.NewCallback(func(hwnd uintptr, uMsg uint32, wParam, lParam uintptr) uintptr {
		switch uMsg {
		case wmSize:
			w.resizeWebView()
			return 0
		case wmGetMinMaxInfo:
			mmi := (*minMaxInfo)(unsafe.Pointer(lParam))
			mmi.ptMinTrackSize.x = int32(w.opts.MinWidth)
			mmi.ptMinTrackSize.y = int32(w.opts.MinHeight)
			return 0
		case wmDropFiles:
			hDrop := wParam
			count, _, _ := procDragQueryFileW.Call(hDrop, 0xFFFFFFFF, 0, 0)
			var paths []string
			buf := make([]uint16, 1024)
			for i := uintptr(0); i < count; i++ {
				n, _, _ := procDragQueryFileW.Call(hDrop, i, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
				if n > 0 {
					paths = append(paths, syscall.UTF16ToString(buf[:n]))
				}
			}
			_, _, _ = procDragFinish.Call(hDrop)
			if len(paths) > 0 && w.opts.OnFilesDropped != nil {
				go w.opts.OnFilesDropped(paths)
			}
			return 0
		case wmAppFocus:
			_, _, _ = procShowWindow.Call(hwnd, swRestore)
			_, _, _ = procSetForegroundWindow.Call(hwnd)
			return 0
		case wmAppQuit:
			_, _, _ = procPostQuitMessage.Call(0)
			return 0
		case wmClose, wmDestroy:
			_, _, _ = procPostQuitMessage.Call(0)
			return 0
		}
		ret, _, _ := procDefWindowProcW.Call(hwnd, uintptr(uMsg), wParam, lParam)
		return ret
	})

	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		lpfnWndProc:   wndProc,
		hInstance:     hInst,
		hCursor:       cursor,
		lpszClassName: className,
	}
	_, _, _ = procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))

	scrW, _, _ := procGetSystemMetrics.Call(0)
	scrH, _, _ := procGetSystemMetrics.Call(1)
	x := (int32(scrW) - int32(w.opts.Width)) / 2
	y := (int32(scrH) - int32(w.opts.Height)) / 2
	if x < 0 {
		x = 40
	}
	if y < 0 {
		y = 40
	}

	hwnd, _, _ := procCreateWindowExW.Call(
		wsExAcceptFiles,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(titlePtr)),
		wsOverlappedWindow,
		uintptr(x), uintptr(y),
		uintptr(w.opts.Width), uintptr(w.opts.Height),
		0, 0, hInst, 0,
	)
	w.mu.Lock()
	w.hwnd = hwnd
	w.mu.Unlock()

	dark := int32(1)
	_, _, _ = procDwmSetWindowAttr.Call(hwnd, 20, uintptr(unsafe.Pointer(&dark)), 4)
	_, _, _ = procDragAcceptFiles.Call(hwnd, 1)
	_, _, _ = procShowWindow.Call(hwnd, swShow)
	_, _, _ = procUpdateWindow.Call(hwnd)

	if !w.initWebView2() {
		// Graceful fallback if WebView2 runtime is absent on legacy Windows
		_ = w.OpenExternal(w.opts.URL)
	}

	var m msg
	for {
		ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(ret) <= 0 {
			break
		}
		_, _, _ = procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		_, _, _ = procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
	return nil
}

func (w *windowsWebView) Focus() {
	w.mu.Lock()
	hwnd := w.hwnd
	w.mu.Unlock()
	if hwnd != 0 {
		_, _, _ = procPostMessageW.Call(hwnd, wmAppFocus, 0, 0)
	}
}

func (w *windowsWebView) EvalJS(script string) {
	w.mu.Lock()
	wv2 := w.webview2
	w.mu.Unlock()
	if wv2 == nil {
		return
	}
	u16, _ := syscall.UTF16PtrFromString(script)
	_, _, _ = syscall.SyscallN(wv2.vtbl.ExecuteScript, uintptr(unsafe.Pointer(wv2)), uintptr(unsafe.Pointer(u16)), 0)
}

func (w *windowsWebView) PickFiles() ([]string, error) {
	buf := make([]uint16, 32768)
	filter, _ := syscall.UTF16FromString("All Files\x00*.*\x00\x00")
	ofn := openFileNameW{
		lStructSize: uint32(unsafe.Sizeof(openFileNameW{})),
		hwndOwner:   w.hwnd,
		lpstrFilter: &filter[0],
		lpstrFile:   &buf[0],
		nMaxFile:    uint32(len(buf)),
		flags:       ofnAllowMultiSel | ofnExplorer | ofnFileMustExist,
	}
	ok, _, _ := procGetOpenFileNameW.Call(uintptr(unsafe.Pointer(&ofn)))
	if ok == 0 {
		return []string{}, nil
	}
	// Parse null-delimited multi-select buffer: [dir, file1, file2, ..., ""] or [singleFile, ""]
	var parts []string
	start := 0
	for i := 0; i < len(buf); i++ {
		if buf[i] == 0 {
			if i == start {
				break
			}
			parts = append(parts, syscall.UTF16ToString(buf[start:i]))
			start = i + 1
		}
	}
	if len(parts) == 0 {
		return []string{}, nil
	}
	if len(parts) == 1 {
		return parts, nil
	}
	dir := parts[0]
	var paths []string
	for _, f := range parts[1:] {
		if strings.TrimSpace(f) != "" {
			paths = append(paths, filepath.Join(dir, f))
		}
	}
	return paths, nil
}

func (w *windowsWebView) CopyText(text string) error {
	u16, err := syscall.UTF16FromString(text)
	if err != nil {
		return err
	}
	sizeBytes := uintptr(len(u16) * 2)
	hMem, _, _ := procGlobalAlloc.Call(gmemMoveable, sizeBytes)
	if hMem == 0 {
		return syscall.EINVAL
	}
	ptr, _, _ := procGlobalLock.Call(hMem)
	if ptr == 0 {
		return syscall.EINVAL
	}
	dst := unsafe.Slice((*uint16)(unsafe.Pointer(ptr)), len(u16))
	copy(dst, u16)
	_, _, _ = procGlobalUnlock.Call(hMem)

	ok, _, _ := procOpenClipboard.Call(0)
	if ok == 0 {
		return syscall.EINVAL
	}
	defer procCloseClipboard.Call()
	_, _, _ = procEmptyClipboard.Call()
	_, _, _ = procSetClipboardData.Call(cfUnicodeText, hMem)
	return nil
}

func (w *windowsWebView) OpenExternal(rawURL string) error {
	verb, _ := syscall.UTF16PtrFromString("open")
	target, _ := syscall.UTF16PtrFromString(rawURL)
	ret, _, _ := procShellExecuteW.Call(0, uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(target)), 0, 0, swShow)
	if ret <= 32 {
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", rawURL).Start()
	}
	return nil
}

func (w *windowsWebView) Quit() {
	w.mu.Lock()
	hwnd := w.hwnd
	w.mu.Unlock()
	if hwnd != 0 {
		_, _, _ = procPostMessageW.Call(hwnd, wmAppQuit, 0, 0)
	}
}
