import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { initMicChoice } from "./audio/devices";
import { initTheme } from "./lib/theme";
import "./index.css";

initTheme(); // before the first paint, so the right theme is there from the start
initMicChoice();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
