//go:build linux && cgo

package webview

/*
#cgo pkg-config: gtk+-3.0 webkit2gtk-4.1

#include <gtk/gtk.h>
#include <webkit2/webkit2.h>
#include <stdlib.h>
#include <string.h>

extern void goLinuxOnFilesDropped(const char* uriList);
extern void goLinuxOnDragState(int active);

static GtkWidget* g_window = NULL;
static WebKitWebView* g_webview = NULL;

static gboolean on_decide_policy(WebKitWebView* web_view,
                                 WebKitPolicyDecision* decision,
                                 WebKitPolicyDecisionType type,
                                 gpointer user_data) {
    if (type == WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION ||
        type == WEBKIT_POLICY_DECISION_TYPE_NEW_WINDOW_ACTION) {
        WebKitNavigationPolicyDecision* nav = WEBKIT_NAVIGATION_POLICY_DECISION(decision);
        WebKitNavigationAction* action = webkit_navigation_policy_decision_get_navigation_action(nav);
        WebKitURIRequest* req = webkit_navigation_action_get_request(action);
        const gchar* uri = webkit_uri_request_get_uri(req);
        if (uri && strncmp(uri, "http://127.0.0.1", 16) != 0) {
            gtk_show_uri_on_window(GTK_WINDOW(g_window), uri, GDK_CURRENT_TIME, NULL);
            webkit_policy_decision_ignore(decision);
            return TRUE;
        }
    }
    return FALSE;
}

static void on_drag_data_received(GtkWidget* widget, GdkDragContext* context,
                                  gint x, gint y, GtkSelectionData* data,
                                  guint info, guint time, gpointer user_data) {
    goLinuxOnDragState(0);
    guchar* raw = gtk_selection_data_get_text(data);
    if (!raw) {
        raw = (guchar*)gtk_selection_data_get_data(data);
    }
    if (raw) {
        goLinuxOnFilesDropped((const char*)raw);
        gtk_drag_finish(context, TRUE, FALSE, time);
    } else {
        gtk_drag_finish(context, FALSE, FALSE, time);
    }
}

static gboolean on_drag_motion(GtkWidget* widget, GdkDragContext* context, gint x, gint y, guint time, gpointer user_data) {
    goLinuxOnDragState(1);
    return TRUE;
}

static void on_drag_leave(GtkWidget* widget, GdkDragContext* context, guint time, gpointer user_data) {
    goLinuxOnDragState(0);
}

static void cfdrop_linux_run(const char* title, const char* url, int w, int h, int minW, int minH) {
    gtk_init(NULL, NULL);
    g_window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
    gtk_window_set_title(GTK_WINDOW(g_window), title);
    gtk_window_set_default_size(GTK_WINDOW(g_window), w, h);
    GdkGeometry geom = {0};
    geom.min_width = minW;
    geom.min_height = minH;
    gtk_window_set_geometry_hints(GTK_WINDOW(g_window), NULL, &geom, GDK_HINT_MIN_SIZE);
    g_signal_connect(g_window, "destroy", G_CALLBACK(gtk_main_quit), NULL);

    g_webview = WEBKIT_WEB_VIEW(webkit_web_view_new());
    g_signal_connect(g_webview, "decide-policy", G_CALLBACK(on_decide_policy), NULL);

    GtkTargetEntry targets[] = { { (gchar*)"text/uri-list", 0, 0 } };
    gtk_drag_dest_set(GTK_WIDGET(g_webview), GTK_DEST_DEFAULT_ALL, targets, 1, GDK_ACTION_COPY);
    g_signal_connect(g_webview, "drag-motion", G_CALLBACK(on_drag_motion), NULL);
    g_signal_connect(g_webview, "drag-leave", G_CALLBACK(on_drag_leave), NULL);
    g_signal_connect(g_webview, "drag-data-received", G_CALLBACK(on_drag_data_received), NULL);

    gtk_container_add(GTK_CONTAINER(g_window), GTK_WIDGET(g_webview));
    webkit_web_view_load_uri(g_webview, url);
    gtk_widget_show_all(g_window);
    gtk_main();
}

static gboolean focus_idle(gpointer data) {
    if (g_window) {
        gtk_window_present(GTK_WINDOW(g_window));
    }
    return G_SOURCE_REMOVE;
}

static void cfdrop_linux_focus(void) {
    g_idle_add(focus_idle, NULL);
}

static gboolean eval_idle(gpointer data) {
    char* js = (char*)data;
    if (g_webview && js) {
        webkit_web_view_evaluate_javascript(g_webview, js, -1, NULL, NULL, NULL, NULL, NULL);
    }
    free(js);
    return G_SOURCE_REMOVE;
}

static void cfdrop_linux_eval_js(const char* js) {
    g_idle_add(eval_idle, strdup(js));
}

typedef struct {
    GMutex mu;
    GCond cond;
    gboolean done;
    char* result;
} PickSync;

static gboolean pick_idle(gpointer data) {
    PickSync* sync = (PickSync*)data;
    GtkFileChooserNative* dialog = gtk_file_chooser_native_new(
        "Choose Files", GTK_WINDOW(g_window),
        GTK_FILE_CHOOSER_ACTION_OPEN, "_Open", "_Cancel");
    gtk_file_chooser_set_select_multiple(GTK_FILE_CHOOSER(dialog), TRUE);
    if (gtk_native_dialog_run(GTK_NATIVE_DIALOG(dialog)) == GTK_RESPONSE_ACCEPT) {
        GSList* list = gtk_file_chooser_get_filenames(GTK_FILE_CHOOSER(dialog));
        GString* acc = g_string_new("");
        for (GSList* it = list; it != NULL; it = it->next) {
            if (acc->len > 0) g_string_append_c(acc, '\n');
            g_string_append(acc, (const char*)it->data);
            g_free(it->data);
        }
        g_slist_free(list);
        sync->result = strdup(acc->str);
        g_string_free(acc, TRUE);
    }
    g_object_unref(dialog);
    g_mutex_lock(&sync->mu);
    sync->done = TRUE;
    g_cond_signal(&sync->cond);
    g_mutex_unlock(&sync->mu);
    return G_SOURCE_REMOVE;
}

static char* cfdrop_linux_pick_files(void) {
    PickSync sync;
    g_mutex_init(&sync.mu);
    g_cond_init(&sync.cond);
    sync.done = FALSE;
    sync.result = NULL;
    g_idle_add(pick_idle, &sync);
    g_mutex_lock(&sync.mu);
    while (!sync.done) {
        g_cond_wait(&sync.cond, &sync.mu);
    }
    g_mutex_unlock(&sync.mu);
    g_mutex_clear(&sync.mu);
    g_cond_clear(&sync.cond);
    return sync.result;
}

static gboolean copy_idle(gpointer data) {
    char* text = (char*)data;
    GtkClipboard* cb = gtk_clipboard_get(GDK_SELECTION_CLIPBOARD);
    gtk_clipboard_set_text(cb, text, -1);
    free(text);
    return G_SOURCE_REMOVE;
}

static void cfdrop_linux_copy(const char* text) {
    g_idle_add(copy_idle, strdup(text));
}

static gboolean quit_idle(gpointer data) {
    gtk_main_quit();
    return G_SOURCE_REMOVE;
}

static void cfdrop_linux_quit(void) {
    g_idle_add(quit_idle, NULL);
}
*/
import "C"
import (
	"net/url"
	"os/exec"
	"strings"
	"sync"
	"unsafe"
)

var (
	linuxCbMu         sync.RWMutex
	linuxOnFiles      func([]string)
	linuxOnDragChange func(bool)
)

//export goLinuxOnFilesDropped
func goLinuxOnFilesDropped(uriList *C.char) {
	if uriList == nil {
		return
	}
	raw := C.GoString(uriList)
	var paths []string
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if strings.HasPrefix(strings.ToLower(line), "file://") {
			if u, err := url.Parse(line); err == nil && u.Path != "" {
				paths = append(paths, u.Path)
			}
		} else {
			paths = append(paths, line)
		}
	}
	if len(paths) == 0 {
		return
	}
	linuxCbMu.RLock()
	fn := linuxOnFiles
	linuxCbMu.RUnlock()
	if fn != nil {
		fn(paths)
	}
}

//export goLinuxOnDragState
func goLinuxOnDragState(active C.int) {
	linuxCbMu.RLock()
	fn := linuxOnDragChange
	linuxCbMu.RUnlock()
	if fn != nil {
		fn(active != 0)
	}
}

type linuxWebView struct {
	opts Options
}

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
	linuxCbMu.Lock()
	linuxOnFiles = opts.OnFilesDropped
	linuxOnDragChange = opts.OnDragStateChanged
	linuxCbMu.Unlock()
	return &linuxWebView{opts: opts}, nil
}

func (l *linuxWebView) Run() error {
	cTitle := C.CString(l.opts.Title)
	cURL := C.CString(l.opts.URL)
	defer C.free(unsafe.Pointer(cTitle))
	defer C.free(unsafe.Pointer(cURL))
	C.cfdrop_linux_run(cTitle, cURL, C.int(l.opts.Width), C.int(l.opts.Height), C.int(l.opts.MinWidth), C.int(l.opts.MinHeight))
	return nil
}

func (l *linuxWebView) Focus() {
	C.cfdrop_linux_focus()
}

func (l *linuxWebView) EvalJS(script string) {
	cJS := C.CString(script)
	defer C.free(unsafe.Pointer(cJS))
	C.cfdrop_linux_eval_js(cJS)
}

func (l *linuxWebView) PickFiles() ([]string, error) {
	res := C.cfdrop_linux_pick_files()
	if res == nil {
		return []string{}, nil
	}
	defer C.free(unsafe.Pointer(res))
	var out []string
	for _, line := range strings.Split(C.GoString(res), "\n") {
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out, nil
}

func (l *linuxWebView) CopyText(text string) error {
	cText := C.CString(text)
	defer C.free(unsafe.Pointer(cText))
	C.cfdrop_linux_copy(cText)
	return nil
}

func (l *linuxWebView) OpenExternal(rawURL string) error {
	return exec.Command("xdg-open", rawURL).Start()
}

func (l *linuxWebView) Quit() {
	C.cfdrop_linux_quit()
}
