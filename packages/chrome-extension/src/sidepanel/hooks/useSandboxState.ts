import { useState, useEffect, useCallback } from "react";
import {
  STORAGE_KEY,
  DEFAULT_STATE,
  type ExtensionState,
} from "../../shared/messages";

async function fetchState(): Promise<ExtensionState> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return (result[STORAGE_KEY] as ExtensionState) ?? DEFAULT_STATE;
}

export function useSandboxState() {
  const [state, setState] = useState<ExtensionState>(DEFAULT_STATE);

  useEffect(() => {
    let cancelled = false;

    // Single initial read on mount
    fetchState()
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch(() => {});

    // Event-driven updates via chrome.storage.onChanged (no polling loop)
    const storageListener = (
      changes: Record<string, chrome.storage.StorageChange>,
    ) => {
      if (changes[STORAGE_KEY]?.newValue) {
        setState(changes[STORAGE_KEY].newValue as ExtensionState);
      }
    };
    chrome.storage.onChanged.addListener(storageListener);

    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(storageListener);
    };
  }, []);

  const escalate = useCallback(() => {
    chrome.runtime.sendMessage({ type: "ESCALATE_REQUEST" }).catch(() => {});
  }, []);

  return { state, escalate };
}
