/**
 * Content script - watches the active editor element and sends TEXT_CHANGED
 * to the service worker when text changes.
 *
 * Supported editors:
 * - <textarea> / <input>
 * - <div contenteditable="true">
 * - CodeMirror (.cm-content)
 * - Monaco (.monaco-editor .view-lines / .inputarea)
 */

const MAX_TEXT = 4000;
const DEBOUNCE_MS = 300;

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastSentText = "";

export function getEditorText(el: Element): string | null {
  // Monaco editor: .inputarea is a hidden textarea inside .monaco-editor
  const monacoRoot = el.closest?.(".monaco-editor");
  if (monacoRoot) {
    const viewLines = monacoRoot.querySelector(".view-lines");
    if (viewLines) {
      return (viewLines.textContent ?? "").replace(/\u00a0/g, " ");
    }
  }

  // CodeMirror 6
  const cmContent = el.closest?.(".cm-content");
  if (cmContent) {
    return cmContent.textContent ?? "";
  }

  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    return el.value;
  }
  if (el instanceof HTMLElement && el.contentEditable === "true") {
    return el.textContent ?? "";
  }
  return null;
}

function guessSource(): string {
  const title = document.title;
  const host = location.hostname;
  const pathMatch = location.pathname.match(/\/([^/]+\.[a-z]{1,6})(?:$|\?)/i);
  if (pathMatch) return pathMatch[1];
  if (title) return title.slice(0, 60);
  return host;
}

function sendText(text: string): void {
  if (text === lastSentText) return;
  lastSentText = text;
  const truncated =
    text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + " [TRUNCATED]" : text;
  chrome.runtime
    .sendMessage({
      type: "TEXT_CHANGED",
      text: truncated,
      source: guessSource(),
    })
    .catch(() => {
      // Service worker may be inactive - harmless
    });
}

function scheduleSend(text: string): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    sendText(text);
  }, DEBOUNCE_MS);
}

function onInput(e: Event): void {
  const el = e.target as Element;
  if (!el) return;
  const text = getEditorText(el);
  if (text === null) return;
  scheduleSend(text);
}

document.addEventListener("input", onInput, { passive: true });
document.addEventListener("keyup", onInput, { passive: true });

const observer = new MutationObserver(() => {
  const active = document.activeElement;
  if (!active) return;
  const text = getEditorText(active);
  if (text !== null) scheduleSend(text);
});

if (document.body) {
  observer.observe(document.body, { childList: true, subtree: true });
}
