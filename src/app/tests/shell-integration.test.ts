import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildLinuxFileManagerEntries,
  buildWindowsRegFile,
  legacyMacWorkflows,
} from "../electron/shell-integration.ts";

const labels = { share: "Share with CF Drop", open: "Open in CF Drop" };

describe("legacyMacWorkflows", () => {
  it("lists the Automator workflows that earlier versions installed", () => {
    assert.deepEqual(legacyMacWorkflows("/Users/me"), [
      "/Users/me/Library/Services/CF Drop - Share.workflow",
      "/Users/me/Library/Services/CF Drop - Open.workflow",
    ]);
  });
});

describe("buildLinuxFileManagerEntries", () => {
  const files = buildLinuxFileManagerEntries(
    { platform: "linux", homeDir: "/home/me", executablePath: "/opt/CF Drop/cfdrop-app" },
    { share: "Partager avec CF Drop", open: "Ouvrir dans CF Drop" },
  );

  it("adds Nautilus scripts named after the localized labels", () => {
    const script = files.find((file) => file.path.endsWith("/nautilus/scripts/Partager avec CF Drop"));
    assert.ok(script?.executable);
    assert.match(script?.content ?? "", /exec "\/opt\/CF Drop\/cfdrop-app" --share "\$@"/);
  });

  it("adds a Dolphin service menu with both actions", () => {
    const menu = files.find((file) => file.path.endsWith("/kio/servicemenus/cfdrop.desktop"));
    assert.match(menu?.content ?? "", /Exec="\/opt\/CF Drop\/cfdrop-app" --share %F/);
    assert.match(menu?.content ?? "", /Name=Ouvrir dans CF Drop/);
  });

  it("adds Nemo actions", () => {
    assert.ok(files.some((file) => file.path.endsWith("/nemo/actions/cfdrop-share.nemo_action")));
  });
});

describe("buildWindowsRegFile", () => {
  const reg = buildWindowsRegFile(
    { platform: "win32", homeDir: "C:\\Users\\me", executablePath: "C:\\Program Files\\CF Drop\\cfdrop-app.exe" },
    labels,
  );

  it("creates both verbs with escaped paths", () => {
    assert.match(reg, /\[HKEY_CURRENT_USER\\Software\\Classes\\\*\\shell\\CFDrop.Share\]/);
    assert.ok(
      reg.includes('@="\\"C:\\\\Program Files\\\\CF Drop\\\\cfdrop-app.exe\\" --share \\"%1\\""'),
    );
    assert.ok(reg.includes('@="Open in CF Drop"'));
  });

  it("removes the entry from the earlier installer and uses CRLF line endings", () => {
    assert.ok(reg.includes("[-HKEY_CURRENT_USER\\Software\\Classes\\*\\shell\\cfdrop]"));
    assert.ok(reg.includes("\r\n"));
  });
});
