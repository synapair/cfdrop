import React from "react";
import { createRoot } from "react-dom/client";
import "@cfdrop/ui/styles.css";
import { CfDropApp } from "@cfdrop/ui";
import { createNativeAdapter } from "./native-adapter.ts";

const adapter = createNativeAdapter();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <CfDropApp adapter={adapter} />
  </React.StrictMode>,
);
