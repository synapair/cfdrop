package webview

type Options struct {
	Title              string
	URL                string
	Width              int
	Height             int
	MinWidth           int
	MinHeight          int
	OnFilesDropped     func(paths []string)
	OnDragStateChanged func(active bool)
}

type Handle interface {
	Run() error
	Focus()
	EvalJS(script string)
	PickFiles() ([]string, error)
	CopyText(text string) error
	OpenExternal(url string) error
	Quit()
}
