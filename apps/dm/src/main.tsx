import "@bardcast/brand/tokens.css";
import "@bardcast/app-kit/base.css";
import { CrashScreen, watchForCrashes } from "@bardcast/app-kit";
import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";

watchForCrashes();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <CrashScreen>
      <App />
    </CrashScreen>
  </React.StrictMode>,
);
