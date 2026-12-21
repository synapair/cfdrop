import React from "react";
import { createRoot } from "react-dom/client";
import "@cfdrop/ui/styles.css";
import { CfDropApp } from "@cfdrop/ui";
import { createDesktopAdapter } from "./desktop-adapter.ts";

const adapter = createDesktopAdapter();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <CfDropApp adapter={adapter} />
  </React.StrictMode>,
);
