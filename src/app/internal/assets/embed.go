package assets

import (
	"embed"
	"io/fs"
)

//go:embed gateway.js
var GatewayJS string

//go:embed all:dist
var embeddedUI embed.FS

func UIFS() (fs.FS, error) {
	return fs.Sub(embeddedUI, "dist")
}
