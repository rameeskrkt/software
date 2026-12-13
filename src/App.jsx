import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import barkuvaEmblem from "./assets/barkuva-emblem.jpg";
import paymentQrImg from "./assets/payment-qr.png";
import { AboutView } from "./components/AboutView";
import { BillingView } from "./components/BillingView";
import { InventoryView } from "./components/InventoryView";
import { PricingView } from "./components/PricingView";
import { ProductCatalogView } from "./components/ProductCatalogView";
import { ProductInspectorDrawer } from "./components/ProductInspectorDrawer";
import { TopNav } from "./components/TopNav";
import {
  adjustStockThunk,
  bulkPriceAdjustThunk,
  checkShopSession,
  clearToast,
  deleteInvoiceThunk,
  deleteProductThunk,
  fetchStorefrontState,
  generateInvoiceThunk,
  importBackupThunk,
  isShopBlockedEffective,
  loginShopThunk,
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
import { subscribeToStateEvents } from "./utils/api";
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
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [localFormError, setLocalFormError] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState(null);

  const toastTimerRef = useRef(null);
  const customerInputRef = useRef(null);
  const pwa = usePwaInstall();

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

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    const shopName = loginShopName.trim();
    const password = loginPassword.trim();
    if (!shopName || !password) {
      setLocalFormError("Please enter both your shop name and password.");
      return;
    }
    setLocalFormError("");
    setShowPassword(false);
    const res = await dispatch(loginShopThunk({ shopName, password }));
    if (loginShopThunk.fulfilled.match(res)) {
      setLoginShopName("");
      setLoginPassword("");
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
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm p-7 space-y-6">
          <div className="flex items-center gap-3">
            <img
              src={barkuvaEmblem}
              alt="Barkuva emblem"
              className="w-12 h-12 rounded-md object-contain bg-white border border-light-outline-variant p-0.5 shrink-0"
            />
            <div>
              <h1 className="font-headline text-title-lg text-light-on-surface">
                {loginShopName.trim() || brand?.name || "Barkuva"} — Shop Login
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Enter the Shop Name &amp; Password provided to you
              </p>
            </div>
          </div>

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">Shop Name</span>
              <input
                type="text"
                required
                value={loginShopName}
                onChange={(e) => setLoginShopName(e.target.value)}
                placeholder="Enter your shop name"
                className="w-full px-3 py-2.5 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">Password</span>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter access password"
                  className="w-full px-3 py-2.5 pr-10 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-mono text-mono-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-light-on-surface-variant hover:text-light-on-surface cursor-pointer flex items-center"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {showPassword ? "visibility_off" : "visibility"}
                  </span>
                </button>
              </div>
            </label>

            {displayError && (
              <div className="p-3 rounded bg-light-error-container text-on-error-container text-body-sm">
                {displayError}
              </div>
            )}

            <button
              type="submit"
              disabled={loginBusy}
              className="w-full py-2.5 px-4 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {loginBusy ? "Signing In..." : "Sign In"}
            </button>
          </form>

          {!pwa.installed && (
            <div className="pt-3 border-t border-light-outline-variant/60 flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant">
                Windows Desktop App (.exe)
              </span>
              <button
                type="button"
                onClick={() => pwa.openModal()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface font-label text-label-sm transition-colors cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[16px] text-light-primary" aria-hidden="true">
                  download
                </span>
                <span>Download .exe</span>
              </button>
            </div>
          )}

          <div className="pt-3 border-t border-light-outline-variant/60 text-center font-label text-label-sm text-light-on-surface-variant">
            Powered by <span className="font-semibold text-light-on-surface">Barkuva</span>
          </div>
        </div>
        <PwaInstallHelpModal
          open={pwa.showHelpModal}
          onClose={pwa.closeHelpModal}
          canPrompt={pwa.canPrompt}
          onPromptInstall={pwa.triggerInstall}
        />
      </div>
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
    <div className="min-h-screen flex flex-col bg-light-surface">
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
        onSelectTab={(tab) => dispatch(setActiveTab(tab))}
        brand={{ ...brand, name: activeShopName }}
        onUpdateBrand={(nextBrand) => dispatch(updateBrandThunk(nextBrand))}
        onExportBackup={handleExportBackup}
        onImportBackup={(data) => dispatch(importBackupThunk(data))}
        onPrimaryAction={handlePrimaryAction}
        visibleTabs={{ catalog: true, inventory: true, pricing: true, billing: true, about: true }}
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
      />

      <main className="flex-1 w-full px-3 sm:px-5 py-gutter-xl pb-12">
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

      <footer className="w-full px-3 sm:px-5 py-4 border-t border-light-outline-variant/60 bg-light-surface-container-lowest/60 text-center">
        <button
          type="button"
          onClick={() => dispatch(setActiveTab("about"))}
          className="font-label text-label-sm text-light-on-surface-variant hover:text-light-primary transition-colors cursor-pointer"
        >
          Powered by <span className="font-semibold text-light-on-surface">Barkuva</span>
        </button>
      </footer>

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
