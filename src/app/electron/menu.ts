/**
 * The application menu. Built from Electron's standard roles, so labels and shortcuts follow
 * the OS language and conventions. The Edit menu is required on macOS for copy and paste.
 */

import { Menu, app, shell } from "electron";
import type { MenuItemConstructorOptions } from "electron";

import { AUTHOR_NAME, AUTHOR_URL, REPOSITORY_URL } from "../../shared/brand.ts";

export function installApplicationMenu(): void {
  const isMac = process.platform === "darwin";
  const isDev = !app.isPackaged;

  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: "appMenu" as const }] : []),
    { role: "fileMenu" },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        ...(isDev
          ? [
              { role: "reload" as const },
              { role: "toggleDevTools" as const },
              { type: "separator" as const },
            ]
          : []),
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        {
          label: "CF Drop on GitHub",
          click: () => void shell.openExternal(REPOSITORY_URL),
        },
        {
          label: "Report an Issue",
          click: () => void shell.openExternal(`${REPOSITORY_URL}/issues/new/choose`),
        },
        { type: "separator" },
        {
          label: `About ${AUTHOR_NAME}`,
          click: () => void shell.openExternal(AUTHOR_URL),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
