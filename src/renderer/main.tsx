import ReactDOM from "react-dom/client";
import { App } from "./App.js";
import "./styles.css";
import "./simple-mode-overrides.css";
import { installTranslator, missingTranslations } from "./i18n/domTranslator.js";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(<App />);
installTranslator();
(window as unknown as { jwMissingTranslations?: () => string[] }).jwMissingTranslations = missingTranslations;

window.setTimeout(() => {
  import("./simple-tests-dom-history-bridge.js").catch((error) => {
    console.warn("No se pudo capturar el historial visual de pruebas.", error);
  });
  import("./simple-session-tests-summary-bridge.js").catch((error) => {
    console.warn("No se pudo cargar el resumen de historial de pruebas en sesión.", error);
  });
}, 0);
