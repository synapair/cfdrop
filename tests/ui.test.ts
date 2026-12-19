import assert from "node:assert/strict";
import { homedir } from "node:os";
import { describe, it } from "node:test";
import { CLI_CATALOGS } from "../src/cli/i18n/index.ts";
import {
  cleanFilePathInput,
  displayWidth,
  renderBarChart,
  renderBox,
  stripAnsi,
} from "../src/cli/ui.ts";
import { CloudflareClient } from "../src/core/cloudflare-client.ts";

describe("cli/ui", () => {
  it("computes visual width accurately for ASCII, ANSI, and CJK full-width characters", () => {
    const twoWideCjk = "\u8a2d\u5b9a"; // 2 full-width CJK ideographs => width 4
    assert.equal(displayWidth("hello"), 5);
    assert.equal(displayWidth("\x1b[31mhello\x1b[0m"), 5);
    assert.equal(displayWidth(twoWideCjk), 4);
    assert.equal(displayWidth(`cfdrop ${twoWideCjk}`), 11);
  });

  it("renders aligned rounded boxes even with mixed localized and ASCII lines", () => {
    const box = renderBox(CLI_CATALOGS.ja["upload.doneTitle"], [
      "URL: https://drop.workers.dev/abc",
      `Status: ${CLI_CATALOGS.ja["common.copiedBadge"]}`,
    ]);
    const lines = box.split("\n").map((l) => displayWidth(stripAnsi(l)));
    assert.ok(lines.length === 4);
    // Top border, body lines, and bottom border must all share the exact same visual width
    for (const width of lines) {
      assert.equal(width, lines[0]);
    }
  });

  it("cleans drag-and-drop file paths (quotes, escaped spaces, tilde expansion)", () => {
    assert.equal(cleanFilePathInput("'/tmp/my report.pdf'"), "/tmp/my report.pdf");
    assert.equal(cleanFilePathInput('"/tmp/my report.pdf"'), "/tmp/my report.pdf");
    assert.equal(cleanFilePathInput("/tmp/my\\ report\\ (1).pdf"), "/tmp/my report (1).pdf");
    assert.equal(cleanFilePathInput("~/Desktop/test.png"), `${homedir()}/Desktop/test.png`);
  });

  it("renders sorted horizontal bar charts for country stats", () => {
    const lines = renderBarChart([
      ["US", 2],
      ["JP", 8],
    ]);
    assert.equal(lines.length, 2);
    assert.match(stripAnsi(lines[0]!), /^JP\s+█+.*8\s+\(\s*80%\)/);
    assert.match(stripAnsi(lines[1]!), /^US\s+█+░+.*2\s+\(\s*20%\)/);
  });
});

describe("core/cloudflare-client verifyConnection", () => {
  it("reports per-service permission diagnostics for Workers, KV, and R2", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/workers/subdomain")) {
        return Response.json({ success: true, result: { subdomain: "demo-user" } });
      }
      if (url.includes("/storage/kv/namespaces")) {
        return Response.json({ success: true, result: [{ id: "kv1", title: "cfdrop" }] });
      }
      if (url.endsWith("/r2/buckets")) {
        return Response.json(
          { success: false, errors: [{ code: 10000, message: "Authentication error" }] },
          { status: 403 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const client = new CloudflareClient({
      accountId: "acc-test",
      apiToken: "tok-test",
      fetchImpl: mockFetch,
    });

    const diag = await client.verifyConnection();
    assert.equal(diag.ok, false);
    assert.equal(diag.workers.ok, true);
    assert.equal(diag.workers.subdomain, "demo-user");
    assert.equal(diag.kv.ok, true);
    assert.equal(diag.kv.count, 1);
    assert.equal(diag.r2.ok, false);
    assert.match(diag.r2.error ?? "", /Authentication error/);
  });
});
