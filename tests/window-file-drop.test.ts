import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const HOOK = fileURLToPath(
  new URL("../src/ui/src/hooks/useWindowFileHandlers.ts", import.meta.url),
);

/** Loads the hook with React and the Dropzone stubbed, so it runs in Node without a DOM. */
async function loadHook(): Promise<(options: Record<string, unknown>) => void> {
  const stubs: Record<string, string> = {
    react: "export const useEffect = (effect) => { effect(); };",
    "../components/Dropzone.tsx": "export const browserFilesToStaged = (files) => [...files];",
  };
  const result = await build({
    entryPoints: [HOOK],
    bundle: true,
    write: false,
    format: "esm",
    plugins: [
      {
        name: "stubs",
        setup(b) {
          b.onResolve({ filter: /^react$|Dropzone\.tsx$/ }, (args) => ({
            path: args.path,
            namespace: "stub",
          }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
            contents: stubs[args.path]!,
          }));
        },
      },
    ],
  });
  const code = Buffer.from(result.outputFiles[0]!.contents).toString("base64");
  const mod = (await import(`data:text/javascript;base64,${code}`)) as {
    useWindowFileHandlers: (options: Record<string, unknown>) => void;
  };
  return mod.useWindowFileHandlers;
}

describe("ui/useWindowFileHandlers drop", () => {
  it("stages a drop once, whether or not the Dropzone already handled it", async () => {
    const useWindowFileHandlers = await loadHook();
    const fakeWindow = new EventTarget();
    const globals = globalThis as unknown as { window?: unknown };
    const originalWindow = globals.window;
    globals.window = fakeWindow;
    try {
      const staged: unknown[] = [];
      const dragging: boolean[] = [];
      useWindowFileHandlers({
        onSelectTab: () => {},
        onAddFiles: (files: unknown[]) => staged.push(...files),
        onPastedFiles: () => {},
        onDraggingChange: (active: boolean) => dragging.push(active),
      });
      const drop = (handled: boolean) => {
        const ev = Object.assign(new Event("drop", { cancelable: true }), {
          dataTransfer: { types: ["Files"], files: ["index.html"] },
        });
        if (handled) ev.preventDefault();
        fakeWindow.dispatchEvent(ev);
        assert.equal(ev.defaultPrevented, true);
      };

      drop(true);
      assert.deepEqual(staged, [], "the Dropzone already staged this file");
      assert.deepEqual(dragging, [false], "the drop overlay still closes");

      drop(false);
      assert.deepEqual(staged, ["index.html"]);
    } finally {
      globals.window = originalWindow;
    }
  });
});
