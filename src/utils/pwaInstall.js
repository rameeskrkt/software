import { useEffect, useState } from "react";

let deferredInstallPrompt =
  typeof window !== "undefined" ? window.__folioInstallPrompt || null : null;
const listeners = new Set();

export function isDesktopApp() {
  if (typeof window === "undefined") return false;
  return Boolean(window.folioDesktop?.isDesktop);
}

function isStandaloneMode() {
  if (typeof window === "undefined") return false;
  return (
    isDesktopApp() ||
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    window.navigator?.standalone === true ||
    window.__folioAppInstalled === true
  );
}

let installed = isStandaloneMode();
let initialized = false;

function syncFromGlobal() {
  if (typeof window !== "undefined") {
    if (window.__folioInstallPrompt) {
      deferredInstallPrompt = window.__folioInstallPrompt;
    }
    if (window.__folioAppInstalled) {
      installed = true;
      deferredInstallPrompt = null;
    }
  }
}

function notify() {
  syncFromGlobal();
  for (const fn of listeners) {
    fn({ canPrompt: Boolean(deferredInstallPrompt), installed });
  }
}

export function initPwaInstallListener() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  syncFromGlobal();
  installed = isStandaloneMode();

  window.addEventListener("folio:install-ready", notify);

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    window.__folioInstallPrompt = e;
    notify();
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    window.__folioInstallPrompt = null;
    window.__folioAppInstalled = true;
    installed = true;
    notify();
  });
}

export function usePwaInstall() {
  const [state, setState] = useState(() => {
    syncFromGlobal();
    return {
      canPrompt: Boolean(deferredInstallPrompt),
      installed: isStandaloneMode()
    };
  });
  const [showHelpModal, setShowHelpModal] = useState(false);

  useEffect(() => {
    initPwaInstallListener();
    const handler = (next) => setState(next);
    listeners.add(handler);
    notify();
    return () => {
      listeners.delete(handler);
    };
  }, []);

  const triggerInstall = async () => {
    syncFromGlobal();
    if (deferredInstallPrompt) {
      try {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice?.outcome === "accepted") {
          deferredInstallPrompt = null;
          window.__folioInstallPrompt = null;
          window.__folioAppInstalled = true;
          installed = true;
          notify();
          return "accepted";
        }
      } catch {
      }
      deferredInstallPrompt = null;
      window.__folioInstallPrompt = null;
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
    openModal: () => setShowHelpModal(true),
    closeHelpModal: () => setShowHelpModal(false),
    triggerInstall
  };
}
