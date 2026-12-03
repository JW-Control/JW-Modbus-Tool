import { useEffect, useState } from "react";
import { currentLanguage, onLanguageChange, setLanguage, type Language } from "./domTranslator.js";

/** ES / EN switch for the sidebar. Its labels are the same in both languages. */
export function LanguageToggle() {
  const [language, setState] = useState<Language>(currentLanguage());
  useEffect(() => {
    const off = onLanguageChange(setState);
    return () => {
      off();
    };
  }, []);
  return (
    <div className="languageToggle" data-no-i18n role="group" aria-label="Idioma / Language">
      {(["es", "en"] as const).map((code) => (
        <button key={code} type="button" className={language === code ? "active" : ""} onClick={() => setLanguage(code)}>
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
