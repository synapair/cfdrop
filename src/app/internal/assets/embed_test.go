package assets

import (
	"io/fs"
	"strings"
	"testing"
)

func TestEmbeddedAssets(t *testing.T) {
	if len(GatewayJS) == 0 || !strings.Contains(GatewayJS, "export default") {
		t.Fatalf("embedded gateway.js appears invalid or empty (len=%d)", len(GatewayJS))
	}

	ui, err := UIFS()
	if err != nil {
		t.Fatalf("UIFS() failed: %v", err)
	}
	html, err := fs.ReadFile(ui, "index.html")
	if err != nil {
		t.Fatalf("missing embedded index.html: %v", err)
	}
	if !strings.Contains(string(html), "<div id=\"root\">") {
		t.Fatalf("unexpected embedded index.html content: %s", string(html))
	}
}
