import React from "react";
import { createRoot } from "react-dom/client";
import "@cfdrop/ui/styles.css";
import { ShareWindow } from "./ShareWindow.tsx";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ShareWindow />
  </React.StrictMode>,
);
