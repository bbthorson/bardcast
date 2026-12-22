import "@bardcast/brand/tokens.css";
import "./index.css";
import { CrashScreen, watchForCrashes } from "@bardcast/app-kit";
import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { SmokeVeil } from "./SmokeVeil.js";

watchForCrashes();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <CrashScreen>
      <App />
      <SmokeVeil />
    </CrashScreen>
  </React.StrictMode>,
);
