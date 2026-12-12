import { useEffect, useState } from "react";

let deferredInstallPrompt = null;
const listeners = new Set();

function isStandaloneMode() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    window.navigator?.standalone === true
  );
}

let installed = isStandaloneMode();
let initialized = false;

function notify() {
  for (const fn of listeners) {
    fn({ canPrompt: Boolean(deferredInstallPrompt), installed });
  }
}

export function initPwaInstallListener() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  installed = isStandaloneMode();

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    notify();
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    installed = true;
    notify();
  });
}

export function usePwaInstall() {
  const [state, setState] = useState(() => ({
    canPrompt: Boolean(deferredInstallPrompt),
    installed
  }));
  const [showHelpModal, setShowHelpModal] = useState(false);

  useEffect(() => {
    initPwaInstallListener();
    const handler = (next) => setState(next);
    listeners.add(handler);
    setState({ canPrompt: Boolean(deferredInstallPrompt), installed });
    return () => {
      listeners.delete(handler);
    };
  }, []);

  const triggerInstall = async () => {
    if (deferredInstallPrompt) {
      try {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice?.outcome === "accepted") {
          deferredInstallPrompt = null;
          installed = true;
          notify();
          return "accepted";
        }
      } catch {
      }
      deferredInstallPrompt = null;
      notify();
      return "dismissed";
    }
    setShowHelpModal(true);
    return "manual";
  };

  return {
    installed: state.installed,
    canPrompt: state.canPrompt,
    showHelpModal,
    closeHelpModal: () => setShowHelpModal(false),
    triggerInstall
  };
}
