import React from "react";
import { createRoot } from "react-dom/client";
import "@cfdrop/ui/styles.css";
import { CfDropApp } from "@cfdrop/ui";
import { AboutSection } from "./AboutSection.tsx";
import { createWebAdapter } from "./web-adapter.ts";
import { pageTitle } from "../seo.ts";

const adapter = createWebAdapter("/api");

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <CfDropApp
      adapter={adapter}
      homeTitle={pageTitle}
      about={(locale) => <AboutSection locale={locale} />}
    />
  </React.StrictMode>,
);
