import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import barkuvaEmblem from "./assets/barkuva-emblem.png";
import paymentQrImg from "./assets/payment-qr.png";
import shopHeroImg from "./assets/shop-hero.jpg";
import { AboutView } from "./components/AboutView";
import { BillingView } from "./components/BillingView";
import { InventoryView } from "./components/InventoryView";
import { PricingView } from "./components/PricingView";
import { ProductCatalogView } from "./components/ProductCatalogView";
import { ProductInspectorDrawer } from "./components/ProductInspectorDrawer";
import { StorefrontSidebar } from "./components/StorefrontSidebar";
import { TopNav } from "./components/TopNav";
import {
  adjustStockThunk,
  bulkPriceAdjustThunk,
  checkShopSession,
  clearToast,
  completeEmailLoginThunk,
  deleteInvoiceThunk,
  deleteProductThunk,
  fetchStorefrontState,
  generateInvoiceThunk,
  importBackupThunk,
  isShopBlockedEffective,
  logoutShopThunk,
  receiveSseStateThunk,
  saveDraftThunk,
  saveProductThunk,
  sessionExpired,
  setActiveTab,
  setSelectedInvoiceId,
  setSyncState,
  setToast,
  syncOfflineQueueThunk,
  tickEffectiveClockThunk,
  toggleInvoiceStatusThunk,
  updateBrandThunk,
  updateGstThunk,
  updateInvoiceThunk,
  updatePriceThunk
} from "./store/storefrontSlice";
import { api, subscribeToStateEvents } from "./utils/api";
import { triggerFileDownload } from "./utils/export";
import { usePwaInstall } from "./utils/pwaInstall";
import { applyUiTheme } from "./utils/theme";

const DESKTOP_EXE_URL =
  (import.meta.env.VITE_DESKTOP_EXE_URL || "").trim() ||
  "https://github.com/rameeskrkt/software/releases/latest/download/Folio-POS-Setup.exe";

function PwaInstallHelpModal({ open, onClose, canPrompt, onPromptInstall }) {
  if (!open) return null;
  const swControlling =
    typeof navigator !== "undefined" && Boolean(navigator.serviceWorker?.controller);
  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-lg p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">download</span>
            </span>
            <div>
              <h2 className="font-headline text-title-md text-light-on-surface">
                Download Windows App (.exe)
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Install Folio POS directly on any shop Windows PC
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <a
          href={DESKTOP_EXE_URL}
          target="_blank"
          rel="noopener noreferrer"
          download="Folio-POS-Setup.exe"
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-primary hover:bg-light-primary-container text-light-on-primary font-label text-label-lg transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            download
          </span>
          <span>Download Folio-POS-Setup.exe</span>
        </a>

        <div className="pt-2 border-t border-light-outline-variant/60 space-y-2">
          <p className="font-label text-label-sm text-light-on-surface-variant">
            Or install directly from your browser:
          </p>
          <ol className="list-decimal list-inside space-y-1 font-body text-body-sm text-light-on-surface">
            <li>
              Click the <strong>Install</strong> icon in the Chrome/Edge address bar, or open menu{" "}
              <strong>⋮</strong> → <strong>Cast, save, and share</strong> →{" "}
              <strong>Install page as app</strong>.
            </li>
            <li>Offline billing &amp; scheduled payment blocks work automatically once signed in.</li>
          </ol>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {!swControlling && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface font-label text-label-md cursor-pointer"
            >
              Refresh Cache
            </button>
          )}
          {canPrompt && (
            <button
              type="button"
              onClick={async () => {
                onClose();
                await onPromptInstall?.();
              }}
              className="px-4 py-2 rounded border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface font-label text-label-md cursor-pointer"
            >
              Browser Install
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

const BANNER_STYLES = {
  info: "bg-light-secondary text-light-on-secondary",
  success: "bg-success text-on-success",
  warning: "bg-warning text-on-warning",
  error: "bg-light-error text-light-on-error"
};

export default function App() {
  const dispatch = useDispatch();
  const {
    authChecked,
    currentUser,
    loginError,
    loginBusy,
    isOnline,
    pendingSyncCount,
    syncing,
    effectiveNow,
    activeTab,
    products,
    invoices,
    draftItems,
    brand,
    gstSettings,
    uiConfig,
    selectedInvoiceId,
    toastMsg
  } = useSelector((s) => s.storefront);

  // Local UI/form state (kept outside Redux)
  const [loginShopName, setLoginShopName] = useState("");
  const [googleClientId, setGoogleClientId] = useState(() =>
    (import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim()
  );
  const [authConfigLoaded, setAuthConfigLoaded] = useState(false);
  const [authConfigError, setAuthConfigError] = useState(false);
  const [gisReady, setGisReady] = useState(false);
  const [requestBusy, setRequestBusy] = useState(false);
  const [pendingLoginReq, setPendingLoginReq] = useState(null); // { requestId, requestToken, email, shopName }
  const [localFormError, setLocalFormError] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const toastTimerRef = useRef(null);
  const customerInputRef = useRef(null);
  const shopNameInputRef = useRef(null);
  const googleBtnContainerRef = useRef(null);
  const loginShopNameRef = useRef("");
  const pwa = usePwaInstall();

  useEffect(() => {
    loginShopNameRef.current = loginShopName;
  }, [loginShopName]);

  const showToast = useCallback(
    (msg) => {
      dispatch(setToast(msg));
    },
    [dispatch]
  );

  // Auto-dismiss toast when toastMsg changes
  useEffect(() => {
    if (!toastMsg) return;
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      dispatch(clearToast());
    }, 2600);
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [toastMsg, dispatch]);

  // Clear legacy localStorage user key if present & verify HttpOnly cookie session
  useEffect(() => {
    try {
      window.localStorage.removeItem("folio_user_v1");
    } catch {
    }
    dispatch(checkShopSession());
  }, [dispatch]);

  // Monitor network online/offline status & auto-sync offline queue
  useEffect(() => {
    const handleOnline = () => {
      dispatch(setSyncState({ isOnline: true, offlineMode: false }));
      if (currentUser?.id) {
        dispatch(syncOfflineQueueThunk({ silent: false }));
        dispatch(fetchStorefrontState());
      }
    };
    const handleOffline = () => {
      dispatch(setSyncState({ isOnline: false, offlineMode: true }));
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [currentUser?.id, dispatch]);

  // Live monotonic clock check for offline scheduled payment blocks
  useEffect(() => {
    if (!currentUser?.id) return;
    dispatch(tickEffectiveClockThunk());
    const timer = window.setInterval(() => {
      dispatch(tickEffectiveClockThunk());
    }, 5000);
    const onFocus = () => dispatch(tickEffectiveClockThunk());
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [currentUser?.id, dispatch]);

  // Load authenticated storefront state + subscribe to live SSE stream
  useEffect(() => {
    if (!currentUser?.id) return;
    dispatch(fetchStorefrontState());

    const unsub = subscribeToStateEvents(
      (msg) => {
        if (msg?.type === "session_revoked") {
          dispatch(sessionExpired("Session ended: shop access was revoked or password changed."));
          return;
        }
        if (msg?.state) {
          dispatch(receiveSseStateThunk(msg.state));
        }
      },
      (isConnected) => {
        if (isConnected) {
          dispatch(setSyncState({ isOnline: true, offlineMode: false }));
          dispatch(syncOfflineQueueThunk({ silent: true }));
        } else if (typeof navigator !== "undefined" && !navigator.onLine) {
          dispatch(setSyncState({ isOnline: false, offlineMode: true }));
        }
      },
      { scope: "shop" }
    );

    return () => {
      unsub();
    };
  }, [currentUser?.id, dispatch]);

  useEffect(() => {
    applyUiTheme(uiConfig?.theme);
  }, [uiConfig]);

  const activeShopName = currentUser?.shopName || brand.name || "Barkuva";

  useEffect(() => {
    document.title = `${activeShopName} — ${brand.tagline || "Product Catalog & Billing"}`;
    const link = document.getElementById("app-favicon");
    if (link) link.setAttribute("href", "/favicon.svg");
  }, [brand.tagline, activeShopName]);

  const loadAuthConfig = useCallback(() => {
    setAuthConfigError(false);
    setAuthConfigLoaded(false);
    api
      .getAuthConfig()
      .then((cfg) => {
        if (cfg?.googleClientId) {
          setGoogleClientId(String(cfg.googleClientId).trim());
        }
        setAuthConfigLoaded(true);
      })
      .catch(() => {
        setAuthConfigError(true);
        setAuthConfigLoaded(true);
      });
  }, []);

  // Load Google OAuth Client ID from backend config when on login screen
  useEffect(() => {
    if (currentUser) return;
    loadAuthConfig();
  }, [currentUser, loadAuthConfig]);

  // Load Google Identity Services script once googleClientId is known
  useEffect(() => {
    if (currentUser || !googleClientId) return;
    if (window.google?.accounts?.id) {
      setGisReady(true);
      return;
    }

    let timer = null;
    const syncReady = () => {
      if (window.google?.accounts?.id) {
        setGisReady(true);
        if (timer) window.clearInterval(timer);
      }
    };

    const existing = document.getElementById("google-gsi-client");
    if (existing) {
      existing.addEventListener("load", syncReady);
      timer = window.setInterval(syncReady, 250);
      return () => {
        existing.removeEventListener("load", syncReady);
        if (timer) window.clearInterval(timer);
      };
    }

    const script = document.createElement("script");
    script.id = "google-gsi-client";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = syncReady;
    script.onerror = () => {
      setLocalFormError("Could not load Google Sign-In. Check your internet connection.");
    };
    document.head.appendChild(script);
    timer = window.setInterval(syncReady, 250);

    return () => {
      if (timer) window.clearInterval(timer);
    };
  }, [currentUser, googleClientId]);

  const handleGoogleCredential = useCallback(async (response) => {
    const shopName = loginShopNameRef.current.trim();
    if (!shopName) {
      setLocalFormError("Please enter your Shop Name first.");
      shopNameInputRef.current?.focus();
      return;
    }
    if (!response?.credential) {
      setLocalFormError("Google sign-in did not return a valid credential.");
      return;
    }
    setLocalFormError("");
    setRequestBusy(true);
    try {
      const res = await api.requestGoogleLogin(response.credential, shopName);
      setPendingLoginReq({
        requestId: res.requestId,
        requestToken: res.requestToken,
        email: res.email,
        shopName: res.shopName
      });
    } catch (err) {
      setLocalFormError(err.message || "Could not send Google login request.");
    } finally {
      setRequestBusy(false);
    }
  }, []);

  // Initialize & render the official Google Sign-In button once authChecked & DOM are ready
  useEffect(() => {
    if (!authChecked || currentUser || pendingLoginReq || !googleClientId || !gisReady) return;
    const container = googleBtnContainerRef.current;
    const gsi = window.google?.accounts?.id;
    if (!container || !gsi) return;

    try {
      gsi.initialize({
        client_id: googleClientId,
        callback: handleGoogleCredential
      });
      container.innerHTML = "";
      const width = Math.min(400, Math.max(220, container.offsetWidth || 320));
      gsi.renderButton(container, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        width
      });
    } catch {
      setLocalFormError("Could not initialize Google Sign-In on this browser.");
    }
  }, [authChecked, currentUser, pendingLoginReq, googleClientId, gisReady, handleGoogleCredential]);

  // Poll backend for approval when waiting on a Google login request
  useEffect(() => {
    if (!pendingLoginReq?.requestId || !pendingLoginReq?.requestToken || currentUser) return;
    let active = true;
    let completing = false;

    const checkStatus = async () => {
      if (!active || completing) return;
      try {
        const res = await api.getEmailLoginStatus(
          pendingLoginReq.requestId,
          pendingLoginReq.requestToken
        );
        if (!active) return;
        if (res?.status === "approved") {
          completing = true;
          const result = await dispatch(
            completeEmailLoginThunk({
              requestId: pendingLoginReq.requestId,
              token: pendingLoginReq.requestToken
            })
          );
          if (completeEmailLoginThunk.fulfilled.match(result)) {
            setPendingLoginReq(null);
            setLoginShopName("");
          } else {
            completing = false;
            setPendingLoginReq(null);
            setLocalFormError(result.payload || "Could not complete sign in.");
          }
        } else if (res?.status === "declined") {
          setPendingLoginReq(null);
          setLocalFormError("Your login request was declined by the administrator.");
        } else if (res?.status === "expired" || res?.status === "cancelled") {
          setPendingLoginReq(null);
          setLocalFormError("Login request expired. Please send a new request.");
        }
      } catch (err) {
        if (!active) return;
        if (err?.status === 404) {
          setPendingLoginReq(null);
          setLocalFormError("Login request expired or was not found. Please try again.");
        }
      }
    };

    checkStatus();
    const timer = window.setInterval(checkStatus, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [pendingLoginReq, currentUser, dispatch]);

  const handleCancelLoginRequest = async () => {
    const current = pendingLoginReq;
    setPendingLoginReq(null);
    setLocalFormError("");
    if (current?.requestId && current?.requestToken) {
      try {
        await api.cancelEmailLogin(current.requestId, current.requestToken);
      } catch {
      }
    }
  };

  const handleLogout = () => {
    dispatch(logoutShopThunk());
  };

  const currencySymbol = "₹";
  const lowStockThreshold = 10;

  const editingProduct =
    editingProductId === null ? null : products.find((p) => p.id === editingProductId) || null;

  const handleOpenAddProduct = () => {
    setEditingProductId(null);
    setDrawerOpen(true);
  };

  const handleEditProduct = (product) => {
    setEditingProductId(product.id);
    setDrawerOpen(true);
  };

  const handleSaveProduct = (entry, existingId) => {
    dispatch(saveProductThunk({ entry, existingId }));
    setDrawerOpen(false);
    setEditingProductId(null);
  };

  const handleDeleteProduct = (id) => {
    dispatch(deleteProductThunk(id));
    setDrawerOpen(false);
    setEditingProductId(null);
  };

  const nextAutoSku = (() => {
    let maxNum = 0;
    for (const p of products) {
      const m = String(p.sku || "").match(/FOL-NEW-(\d+)/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
    return `FOL-NEW-${String(maxNum + 1).padStart(3, "0")}`;
  })();

  const handleExportBackup = () => {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      products,
      invoices,
      brand,
      gstSettings
    };
    triggerFileDownload(
      "store-backup.json",
      JSON.stringify(payload, null, 2),
      "application/json;charset=utf-8;"
    );
    showToast("Downloaded store-backup.json");
  };

  const handlePrimaryAction = () => {
    if (activeTab === "billing") {
      customerInputRef.current?.focus();
    } else {
      handleOpenAddProduct();
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-light-primary border-t-transparent rounded-full animate-spin" />
          <p className="font-body text-body-md text-light-on-surface-variant">Loading...</p>
        </div>
      </div>
    );
  }

  // 1. Shop Login Gate
  if (!currentUser) {
    const displayError = localFormError || loginError;
    return (
      <main className="min-h-screen w-full bg-light-surface text-light-on-surface flex items-center justify-center p-gutter-md sm:p-gutter-xl">
        <section
          aria-label="Barkuva Shop Login"
          className="w-full max-w-5xl rounded-xl bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden grid grid-cols-1 lg:grid-cols-12 shadow-sm"
        >
          {/* Left Visual Theme Panel */}
          <div className="relative lg:col-span-6 min-h-52 sm:min-h-72 lg:min-h-[620px] bg-light-surface-container overflow-hidden flex flex-col justify-end">
            <img
              src={shopHeroImg}
              alt="Warm sunlit boutique shop counter with terracotta accents and modern point-of-sale display"
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"
            />

            <div className="relative z-10 p-gutter-xl flex flex-col gap-gutter-sm">
              <div className="inline-flex items-center gap-gutter-xs self-start px-3 py-1 rounded-full bg-light-surface-container-lowest/90 border border-light-outline-variant">
                <span className="material-symbols-outlined text-light-primary text-[16px]" aria-hidden="true">
                  storefront
                </span>
                <span className="font-label text-label-sm text-light-on-surface">
                  Barkuva Shop Portal
                </span>
              </div>
              <h2 className="font-headline text-headline-md text-light-on-primary text-balance">
                Your counter, inventory, and daily sales in one calm workspace.
              </h2>
              <p className="font-body text-body-sm text-light-inverse-on-surface text-pretty max-w-prose">
                Enter your Shop Name and verify with Google — once the administrator allows your request, your workspace opens automatically.
              </p>
            </div>
          </div>

          {/* Right Login Form Panel */}
          <div className="lg:col-span-6 p-gutter-lg sm:p-gutter-xl lg:p-section flex flex-col justify-between gap-gutter-xl bg-light-surface-container-lowest">
            <div className="flex flex-col gap-gutter-xl">
              {/* Brand & Screen Title */}
              <header className="flex items-center gap-gutter-md">
                <img
                  src={barkuvaEmblem}
                  alt="Barkuva emblem"
                  className="w-16 h-16 shrink-0 rounded-md bg-white border border-light-outline-variant p-1 object-contain"
                />

                <div className="flex flex-col gap-gutter-xs">
                  <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
                    Barkuva — Shop Login
                  </h1>
                  <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
                    {pendingLoginReq
                      ? "Waiting for administrator approval"
                      : "Enter your Shop Name & verify with your Google account"}
                  </p>
                </div>
              </header>

              {pendingLoginReq ? (
                <div className="rounded-md border border-light-primary/30 bg-light-surface-container-low p-gutter-lg flex flex-col gap-gutter-md">
                  <div className="flex items-center gap-gutter-sm">
                    <span className="w-9 h-9 rounded-full bg-light-primary/15 text-light-primary flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[20px] animate-pulse" aria-hidden="true">
                        mark_email_read
                      </span>
                    </span>
                    <div className="min-w-0">
                      <div className="font-headline text-title-md text-light-on-surface">
                        Approval Request Sent
                      </div>
                      <div className="font-body text-body-sm text-light-on-surface-variant">
                        Shop: <strong className="text-light-on-surface">{pendingLoginReq.shopName}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="material-symbols-outlined text-[18px] text-light-primary shrink-0" aria-hidden="true">
                        mail
                      </span>
                      <span className="font-mono text-mono-md text-light-on-surface truncate">
                        {pendingLoginReq.email}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" aria-hidden="true" />
                      <span>Pending</span>
                    </span>
                  </div>

                  <p className="font-body text-body-sm text-light-on-surface-variant leading-relaxed">
                    Once the administrator clicks <strong>Allow</strong> for{" "}
                    <strong className="text-light-on-surface">{pendingLoginReq.email}</strong> in the backend panel, you will be signed in automatically.
                  </p>

                  <button
                    type="button"
                    onClick={handleCancelLoginRequest}
                    className="w-full py-2.5 px-4 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
                  >
                    Cancel &amp; Use Another Account
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-gutter-lg">
                  <label className="flex flex-col gap-gutter-xs w-full">
                    <span className="font-label text-label-md text-light-on-surface">
                      1. Shop Name
                    </span>
                    <input
                      ref={shopNameInputRef}
                      type="text"
                      required
                      autoComplete="organization"
                      value={loginShopName}
                      onChange={(e) => {
                        setLoginShopName(e.target.value);
                        if (localFormError) setLocalFormError("");
                      }}
                      placeholder="Enter your shop name"
                      className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-gutter-md py-3 font-body text-body-md text-light-on-surface placeholder:text-light-outline focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary transition-colors duration-state-change ease-state-change"
                    />
                  </label>

                  <div className="flex flex-col gap-gutter-xs w-full">
                    <span className="font-label text-label-md text-light-on-surface">
                      2. Verify with Google Account
                    </span>

                    {typeof window !== "undefined" &&
                    window.location.protocol === "http:" &&
                    !["localhost", "127.0.0.1"].includes(window.location.hostname) ? (
                      <div className="p-3.5 rounded border border-warning/40 bg-warning-container text-on-warning-container font-body text-body-sm space-y-1">
                        <div className="font-label text-label-md">HTTPS Required for Google Sign-In</div>
                        <p>
                          On tablets or phones, please open{" "}
                          <a
                            href="https://software-p8s6.onrender.com"
                            className="font-mono underline font-semibold"
                          >
                            https://software-p8s6.onrender.com
                          </a>{" "}
                          to use Google Sign-In.
                        </p>
                      </div>
                    ) : !googleClientId && !authConfigLoaded ? (
                      <div className="w-full py-2.5 px-4 rounded border border-light-outline-variant bg-light-surface-container-low text-center font-body text-body-sm text-light-on-surface-variant flex items-center justify-center gap-2">
                        <span className="w-4 h-4 border-2 border-light-primary border-t-transparent rounded-full animate-spin shrink-0" />
                        <span>Connecting to server...</span>
                      </div>
                    ) : !googleClientId && authConfigError ? (
                      <div className="p-3.5 rounded border border-light-outline-variant bg-light-surface-container-low font-body text-body-sm text-light-on-surface flex items-center justify-between gap-3">
                        <span>Server is waking up or unreachable.</span>
                        <button
                          type="button"
                          onClick={loadAuthConfig}
                          className="px-3 py-1.5 rounded bg-light-primary text-light-on-primary font-label text-label-sm cursor-pointer shrink-0"
                        >
                          Retry
                        </button>
                      </div>
                    ) : !googleClientId && authConfigLoaded ? (
                      <div className="p-3.5 rounded border border-warning/40 bg-warning-container text-on-warning-container font-body text-body-sm space-y-1">
                        <div className="font-label text-label-md">Google Sign-In Setup Required</div>
                        <p>
                          Set <code className="font-mono font-semibold">GOOGLE_CLIENT_ID</code> in your server <code className="font-mono">.env</code> or Render Environment Variables to enable official Google verification.
                        </p>
                      </div>
                    ) : (
                      <div className="relative min-h-[44px]">
                        <div
                          ref={googleBtnContainerRef}
                          className={`min-h-[44px] flex items-center transition-opacity ${
                            !loginShopName.trim()
                              ? "opacity-0 pointer-events-none"
                              : requestBusy || loginBusy
                                ? "opacity-60 pointer-events-none"
                                : "opacity-100"
                          }`}
                        />
                        {!loginShopName.trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              setLocalFormError("Please enter your Shop Name first.");
                              shopNameInputRef.current?.focus();
                            }}
                            className="absolute inset-0 z-10 w-full h-full rounded border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container flex items-center justify-center gap-2 px-4 text-body-sm font-label text-light-on-surface-variant transition-colors cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
                              storefront
                            </span>
                            <span>Enter Shop Name above to enable Google Sign-In</span>
                          </button>
                        )}
                        {!gisReady && googleClientId && (
                          <div className="w-full py-2.5 px-4 rounded border border-light-outline-variant bg-light-surface-container-low text-center font-body text-body-sm text-light-on-surface-variant">
                            Loading Google Sign-In...
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {requestBusy && (
                    <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant font-body text-body-sm text-light-on-surface flex items-center gap-2">
                      <span className="w-4 h-4 border-2 border-light-primary border-t-transparent rounded-full animate-spin shrink-0" />
                      <span>Sending verified Google request to backend...</span>
                    </div>
                  )}

                  {displayError && (
                    <div
                      role="alert"
                      className="rounded border border-light-error/30 bg-light-error-container px-gutter-md py-3 flex items-center gap-gutter-sm text-on-error-container font-body text-body-sm"
                    >
                      <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
                        error_outline
                      </span>
                      <span>{displayError}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Desktop App & Attribution Footer */}
            <div className="flex flex-col gap-gutter-lg">
              {!pwa.installed && (
                <div className="pt-gutter-lg border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-body text-body-md text-light-on-surface">
                      Windows Desktop App (.exe)
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      Dedicated POS &amp; receipt terminal
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => pwa.openModal()}
                    className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-2.5 rounded bg-light-surface-container-low text-light-primary border border-light-outline-variant font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      download
                    </span>
                    <span>Download .exe</span>
                  </button>
                </div>
              )}

              <footer className="pt-gutter-md border-t border-light-outline-variant flex items-center justify-between gap-gutter-md">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Powered by <strong className="text-light-on-surface font-semibold">Barkuva</strong>
                </span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant">
                  POS v2.0
                </span>
              </footer>
            </div>
          </div>
        </section>

        <PwaInstallHelpModal
          open={pwa.showHelpModal}
          onClose={pwa.closeHelpModal}
          canPrompt={pwa.canPrompt}
          onPromptInstall={pwa.triggerInstall}
        />
      </main>
    );
  }

  // 2. Per-Shop UI Block Screen (Immediate or Scheduled Offline/Online Reconnection Payment QR Scanner)
  if (isShopBlockedEffective(currentUser, effectiveNow)) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-7 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 mx-auto rounded-full bg-light-error-container text-light-error flex items-center justify-center">
            <span className="material-symbols-outlined text-[24px]">qr_code_scanner</span>
          </div>

          <div className="space-y-1.5">
            <h1 className="font-headline text-headline-md text-light-on-surface">
              Reconnection Required
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant">
              Please send ₹499 using the scanner below to keep your connection active.
            </p>
          </div>

          <div className="mx-auto w-56 h-56 bg-white p-3 rounded-md border border-light-outline-variant shadow-xs flex items-center justify-center">
            <img
              src={paymentQrImg}
              alt="Scan QR code to pay ₹499"
              className="w-full h-full object-contain"
            />
          </div>

          <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-md">
            <span>Amount to Pay: ₹499</span>
          </div>

          <div className="text-body-sm text-light-on-surface-variant pt-1">
            Shop: <span className="font-semibold text-light-on-surface">{currentUser.shopName}</span>
          </div>

          <button
            type="button"
            onClick={() => dispatch(fetchStorefrontState())}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              sync
            </span>
            <span>Check Payment Status</span>
          </button>

          <div className="pt-3 border-t border-light-outline-variant/60 font-label text-label-sm text-light-on-surface-variant">
            Powered by <span className="font-semibold text-light-on-surface">Barkuva</span>
          </div>
        </div>
      </div>
    );
  }

  // 3. Maintenance Screen
  if (uiConfig?.maintenance?.enabled) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 mx-auto rounded-full bg-light-surface-container-low text-light-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[24px]">engineering</span>
          </div>
          <h1 className="font-headline text-headline-md text-light-on-surface">
            {uiConfig.maintenance.title || "Storefront Paused"}
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant">
            {uiConfig.maintenance.message}
          </p>
          <div className="pt-3 border-t border-light-outline-variant/60 font-label text-label-sm text-light-on-surface-variant">
            Powered by <span className="font-semibold text-light-on-surface">Barkuva</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-light-surface overflow-x-clip">
      {currentUser?.uiMessage && (
        <div
          role="alert"
          className="bg-light-primary text-light-on-primary px-4 py-2.5 text-center font-label text-label-md flex items-center justify-center gap-2 shadow-sm"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            campaign
          </span>
          <span>{currentUser.uiMessage}</span>
        </div>
      )}

      {uiConfig?.banner?.enabled && uiConfig?.banner?.text && (
        <div
          className={`px-4 py-2 text-center text-body-sm font-label flex items-center justify-center gap-2 ${
            BANNER_STYLES[uiConfig.banner.tone] || BANNER_STYLES.info
          }`}
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            info
          </span>
          <span>{uiConfig.banner.text}</span>
        </div>
      )}

      <TopNav
        activeTab={activeTab}
        brand={{ ...brand, name: activeShopName }}
        onUpdateBrand={(nextBrand) => dispatch(updateBrandThunk(nextBrand))}
        onExportBackup={handleExportBackup}
        onImportBackup={(data) => dispatch(importBackupThunk(data))}
        onPrimaryAction={handlePrimaryAction}
        showPrimaryAction={activeTab !== "about"}
        showBrandCustomizer={true}
        primaryActionLabel={uiConfig?.storefront?.primaryActionLabel}
        readOnlyMode={false}
        currentUser={currentUser}
        onLogout={handleLogout}
        syncStatus={{
          isOnline,
          pendingSyncCount,
          syncing,
          onSyncNow: () => dispatch(syncOfflineQueueThunk({ silent: false }))
        }}
        onInstallApp={!pwa.installed ? pwa.openModal : null}
        onOpenMobileMenu={() => setMobileSidebarOpen(true)}
      />

      <div className="flex-1 flex min-h-0">
        <StorefrontSidebar
          activeTab={activeTab}
          onSelectTab={(tab) => dispatch(setActiveTab(tab))}
          visibleTabs={{ catalog: true, inventory: true, pricing: true, billing: true, about: true }}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          <main className="flex-1 w-full px-3 sm:px-6 py-gutter-xl pb-12">
        {activeTab === "catalog" && (
          <ProductCatalogView
            products={products}
            onEditProduct={handleEditProduct}
            onDeleteProduct={handleDeleteProduct}
            currencySymbol={currencySymbol}
            lowStockThreshold={lowStockThreshold}
            catalogTitle={uiConfig?.storefront?.catalogTitle || "Product Catalog"}
            catalogSubtitle={
              uiConfig?.storefront?.catalogSubtitle ||
              "Manage SKUs, studio costs, retail pricing, and stock levels across your collections."
            }
          />
        )}

        {activeTab === "inventory" && (
          <InventoryView
            products={products}
            onAdjustStock={(productId, delta) => dispatch(adjustStockThunk({ productId, delta }))}
            onEditProduct={handleEditProduct}
            currencySymbol={currencySymbol}
            lowStockThreshold={lowStockThreshold}
          />
        )}

        {activeTab === "pricing" && (
          <PricingView
            products={products}
            onUpdatePrice={(productId, cost, retail) =>
              dispatch(updatePriceThunk({ productId, cost, retail }))
            }
            onApplyCollectionAdjustment={(category, pctChange) =>
              dispatch(bulkPriceAdjustThunk({ category, pctChange }))
            }
            currencySymbol={currencySymbol}
          />
        )}

        {activeTab === "billing" && (
          <BillingView
            products={products}
            invoices={invoices}
            draftItems={draftItems}
            onChangeDraftItems={(nextOrUpdater) => dispatch(saveDraftThunk(nextOrUpdater))}
            onGenerateInvoice={(customer, phone, discountPct, paymentMethod) =>
              dispatch(generateInvoiceThunk({ customer, phone, discountPct, paymentMethod }))
            }
            onUpdateInvoice={(invoiceId, customer, phone, discountPct, paymentMethod) =>
              dispatch(
                updateInvoiceThunk({ invoiceId, customer, phone, discountPct, paymentMethod })
              )
            }
            onDeleteInvoice={(invoiceId) => dispatch(deleteInvoiceThunk(invoiceId))}
            onToggleInvoiceStatus={(invoiceId) => dispatch(toggleInvoiceStatusThunk(invoiceId))}
            selectedInvoiceId={selectedInvoiceId}
            onSelectInvoice={(id) => dispatch(setSelectedInvoiceId(id))}
            onShowToast={showToast}
            customerInputRef={customerInputRef}
            brandName={activeShopName}
            gstSettings={gstSettings}
            onUpdateGstSettings={(nextGst) => dispatch(updateGstThunk(nextGst))}
          />
        )}

        {activeTab === "about" && (
          <AboutView shopName={currentUser?.shopName} />
        )}
      </main>

          <footer className="w-full px-3 sm:px-6 py-4 border-t border-light-outline-variant/60 bg-light-surface-container-lowest/60 text-center">
            <button
              type="button"
              onClick={() => dispatch(setActiveTab("about"))}
              className="font-label text-label-sm text-light-on-surface-variant hover:text-light-primary transition-colors cursor-pointer"
            >
              Powered by <span className="font-semibold text-light-on-surface">Barkuva</span>
            </button>
          </footer>
        </div>
      </div>

      <ProductInspectorDrawer
        isOpen={drawerOpen}
        product={editingProduct}
        nextSku={nextAutoSku}
        onClose={() => {
          setDrawerOpen(false);
          setEditingProductId(null);
        }}
        onSave={handleSaveProduct}
        onDelete={handleDeleteProduct}
      />

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded bg-light-inverse-surface text-light-inverse-on-surface shadow-lg flex items-center gap-2"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            check_circle
          </span>
          <span className="font-body text-body-md">{toastMsg}</span>
        </div>
      )}

      <PwaInstallHelpModal
          open={pwa.showHelpModal}
          onClose={pwa.closeHelpModal}
          canPrompt={pwa.canPrompt}
          onPromptInstall={pwa.triggerInstall}
        />
    </div>
  );
}
