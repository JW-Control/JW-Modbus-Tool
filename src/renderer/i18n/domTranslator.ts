// Idioma de la interfaz. La app está escrita en español; para inglés, un
// observador del DOM cambia cada texto visible (y los atributos title,
// placeholder y aria-label) por su traducción del diccionario. Así no hay que
// envolver cada texto de React, y React sigue pintando en español: cuando
// cambia un texto, el observador lo traduce de nuevo. Al volver a español se
// restauran los textos originales.
import { englishPatterns, englishTexts } from "./en.js";

export type Language = "es" | "en";

const STORAGE_KEY = "jw-modbus-tool.language.v1";
const ATTRIBUTES = ["title", "placeholder", "aria-label"] as const;
/** Data, not interface: frames, hex values, file paths, user text. */
const SKIP_SELECTOR = "style, script, .mono, code, pre, textarea, [data-no-i18n], .simRegInput";

const originalText = new WeakMap<Text, string>();
const originalAttributes = new WeakMap<Element, Map<string, string>>();
const missing = new Set<string>();
let current: Language = "es";
let observer: MutationObserver | null = null;
const listeners = new Set<(language: Language) => void>();

export function storedLanguage(): Language {
  try {
    return localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "es";
  } catch {
    return "es";
  }
}

export function currentLanguage(): Language {
  return current;
}

export function onLanguageChange(listener: (language: Language) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Spanish texts seen in English mode with no translation (for development). */
export function missingTranslations(): string[] {
  return [...missing].sort();
}

/** Translates one Spanish text; returns it unchanged when there is no entry. */
export function translate(text: string, language: Language = current): string {
  if (language === "es") return text;
  const trimmed = text.trim();
  if (!trimmed || !/[A-Za-zÁÉÍÓÚáéíóúñÑ¿¡]/.test(trimmed)) return text;
  const exact = englishTexts[trimmed];
  let result: string | undefined = exact;
  if (result === undefined) {
    for (const [pattern, replacement] of englishPatterns) {
      if (pattern.test(trimmed)) {
        result = trimmed.replace(pattern, (...groups: string[]) =>
          replacement.replace(/\$(\d)/g, (_, index: string) => translate(groups[Number(index)] ?? "", language))
        );
        break;
      }
    }
  }
  if (result === undefined) {
    if (/[a-záéíóúñ]{3}/i.test(trimmed) && (!/^[\w.:/\\-]+$/.test(trimmed) || /^[A-ZÁÉÍÓÚÑ]?[a-záéíóúñ]+$/.test(trimmed))) missing.add(trimmed);
    return text;
  }
  const lead = text.slice(0, text.indexOf(trimmed));
  const tail = text.slice(text.indexOf(trimmed) + trimmed.length);
  return `${lead}${result}${tail}`;
}

export function setLanguage(language: Language): void {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Private mode: the choice lasts until the app closes.
  }
  if (language === current) return;
  current = language;
  document.documentElement.lang = language;
  if (language === "en") {
    translateTree(document.body);
    startObserver();
  } else {
    observer?.disconnect();
    observer = null;
    restoreTree(document.body);
  }
  listeners.forEach((listener) => listener(language));
}

export function installTranslator(): void {
  if (storedLanguage() === "en") setLanguage("en");
}

function startObserver(): void {
  if (observer) return;
  observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "characterData" && mutation.target instanceof Text) translateTextNode(mutation.target, true);
      else if (mutation.type === "attributes" && mutation.target instanceof Element && mutation.attributeName) translateAttribute(mutation.target, mutation.attributeName, true);
      else mutation.addedNodes.forEach((node) => translateTree(node));
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRIBUTES] });
}

function skipped(node: Node): boolean {
  const element = node instanceof Element ? node : node.parentElement;
  return Boolean(element?.closest(SKIP_SELECTOR));
}

function translateTree(root: Node): void {
  if (root instanceof Text) return translateTextNode(root, false);
  if (!(root instanceof Element) || skipped(root)) return;
  for (const name of ATTRIBUTES) if (root.hasAttribute(name)) translateAttribute(root, name, false);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) translateTextNode(node, false);
    else if (node instanceof Element) {
      if (node.matches(SKIP_SELECTOR)) continue;
      for (const name of ATTRIBUTES) if (node.hasAttribute(name)) translateAttribute(node, name, false);
    }
  }
}

function translateTextNode(node: Text, _changed: boolean): void {
  if (skipped(node)) return;
  const value = node.nodeValue ?? "";
  const known = originalText.get(node);
  // Our own write (or a node already done) comes back: leave it.
  if (known !== undefined && translate(known, "en") === value) return;
  const translated = translate(value, "en");
  originalText.set(node, value);
  if (translated !== value) node.nodeValue = translated;
}

function translateAttribute(element: Element, name: string, _changed: boolean): void {
  if (skipped(element)) return;
  const value = element.getAttribute(name) ?? "";
  const originals = originalAttributes.get(element) ?? new Map<string, string>();
  const known = originals.get(name);
  if (known !== undefined && translate(known, "en") === value) return;
  const translated = translate(value, "en");
  originals.set(name, value);
  originalAttributes.set(element, originals);
  if (translated !== value) element.setAttribute(name, translated);
}

function restoreTree(root: Node): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node: Node | null = root; node; node = walker.nextNode()) {
    if (node instanceof Text) {
      const original = originalText.get(node);
      if (original !== undefined && node.nodeValue !== original) node.nodeValue = original;
    } else if (node instanceof Element) {
      originalAttributes.get(node)?.forEach((value, name) => node instanceof Element && node.setAttribute(name, value));
    }
  }
}
