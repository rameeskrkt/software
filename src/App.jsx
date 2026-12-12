import { useCallback, useEffect, useRef, useState } from "react";
import paymentQrImg from "./assets/payment-qr.png";
import { BillingView } from "./components/BillingView";
import { InventoryView } from "./components/InventoryView";
import { PricingView } from "./components/PricingView";
import { ProductCatalogView } from "./components/ProductCatalogView";
import { ProductInspectorDrawer } from "./components/ProductInspectorDrawer";
import { TopNav } from "./components/TopNav";
import { api, subscribeToStateEvents } from "./utils/api";
import { triggerFileDownload } from "./utils/export";
import { applyUiTheme } from "./utils/theme";

const DEFAULT_BRAND = {
  name: "Folio",
  icon: "inventory_2",
  logoImage: "",
  tagline: "Product Catalog & Billing"
};

const DEFAULT_GST = {
  gstNumber: "",
  gstRate: 8
};

const DEFAULT_UI_CONFIG = {
  theme: {
    primaryColor: "#972B16",
    surfacePreset: "warm",
    borderRadius: "balanced",
    compactMode: false
  },
  navigation: {
    visibleTabs: {
      catalog: true,
      inventory: true,
      pricing: true,
      billing: true
    },
    defaultTab: "catalog",
    showPrimaryAction: true,
    showBrandCustomizer: true,
    showBackendLink: false
  },
  banner: {
    enabled: false,
    text: "",
    tone: "info"
  },
  maintenance: {
    enabled: false,
    title: "Storefront Paused",
    message: "This interface is currently under maintenance."
  },
  storefront: {
    currencySymbol: "₹",
    lowStockThreshold: 10,
    readOnlyMode: false,
    catalogTitle: "Product Catalog",
    catalogSubtitle:
      "Manage SKUs, studio costs, retail pricing, and stock levels across your collections.",
    primaryActionLabel: ""
  },
  remoteCommand: null
};

const BANNER_STYLES = {
  info: "bg-light-secondary text-light-on-secondary",
  success: "bg-success text-on-success",
  warning: "bg-warning text-on-warning",
  error: "bg-light-error text-light-on-error"
};

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [loginShopName, setLoginShopName] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);

  const [activeTab, setActiveTab] = useState("catalog");
  const [products, setProducts] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [draftItems, setDraftItems] = useState([]);
  const [brand, setBrand] = useState(DEFAULT_BRAND);
  const [gstSettings, setGstSettings] = useState(DEFAULT_GST);
  const [uiConfig, setUiConfig] = useState(DEFAULT_UI_CONFIG);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);

  const toastTimerRef = useRef(null);
  const customerInputRef = useRef(null);
  const lastCommandNonceRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 2600);
  }, []);

  const clearClientSession = useCallback((reason = "") => {
    setCurrentUser(null);
    setProducts([]);
    setInvoices([]);
    setDraftItems([]);
    setSelectedInvoiceId(null);
    if (reason) setLoginError(reason);
  }, []);

  const applyServerState = useCallback(
    (serverState) => {
      if (!serverState) return;
      if (serverState.myShop) {
        setCurrentUser(serverState.myShop);
      }
      if (Array.isArray(serverState.products)) setProducts(serverState.products);
      if (Array.isArray(serverState.invoices)) {
        setInvoices(serverState.invoices);
        setSelectedInvoiceId((curr) =>
          serverState.invoices.some((i) => i.id === curr)
            ? curr
            : serverState.invoices[0]?.id || null
        );
      }
      if (Array.isArray(serverState.draftItems)) setDraftItems(serverState.draftItems);
      if (serverState.brand) setBrand(serverState.brand);
      if (serverState.gstSettings) setGstSettings(serverState.gstSettings);
      if (serverState.uiConfig) {
        setUiConfig(serverState.uiConfig);
        const cmd = serverState.uiConfig.remoteCommand;
        if (cmd?.nonce && cmd.nonce !== lastCommandNonceRef.current) {
          const isFirstLoad = lastCommandNonceRef.current === null;
          lastCommandNonceRef.current = cmd.nonce;
          if (!isFirstLoad) {
            if (cmd.type === "switch_tab" && cmd.payload?.tab) {
              setActiveTab(cmd.payload.tab);
            } else if (cmd.type === "toast" && cmd.payload?.message) {
              showToast(cmd.payload.message);
            }
          }
        }
      }
    },
    [showToast]
  );

  // Clear legacy plain-text localStorage user key if present
  useEffect(() => {
    try {
      window.localStorage.removeItem("folio_user_v1");
    } catch {
    }
  }, []);

  // Verify HttpOnly session cookie on initial load
  useEffect(() => {
    let mounted = true;
    api
      .getShopSession()
      .then((res) => {
        if (!mounted) return;
        if (res?.authenticated && res?.user) {
          setCurrentUser(res.user);
        }
        setAuthChecked(true);
      })
      .catch(() => {
        if (mounted) setAuthChecked(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Load authenticated storefront state + subscribe to live SSE stream
  useEffect(() => {
    if (!currentUser?.id) return;
    let mounted = true;

    api
      .getState()
      .then((data) => {
        if (!mounted) return;
        if (data?.uiConfig?.remoteCommand?.nonce) {
          lastCommandNonceRef.current = data.uiConfig.remoteCommand.nonce;
        }
        applyServerState(data);
      })
      .catch((err) => {
        if (!mounted) return;
        if (err.status === 401) {
          clearClientSession("Session expired. Please sign in again.");
        }
      });

    const unsub = subscribeToStateEvents(
      (msg) => {
        if (!mounted) return;
        if (msg?.type === "session_revoked") {
          clearClientSession("Session ended: shop access was revoked or password changed.");
          return;
        }
        if (msg?.state) applyServerState(msg.state);
      },
      undefined,
      { scope: "shop" }
    );

    return () => {
      mounted = false;
      unsub();
    };
  }, [currentUser?.id, applyServerState, clearClientSession]);

  // Apply dynamic theme CSS variables
  useEffect(() => {
    applyUiTheme(uiConfig?.theme);
  }, [uiConfig]);

  const activeShopName = currentUser?.shopName || brand.name || "Folio";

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
      setLoginError("Please enter both your shop name and password.");
      return;
    }
    setLoginBusy(true);
    setLoginError("");
    setShowPassword(false);
    try {
      const res = await api.loginShop(shopName, password);
      if (res?.state) applyServerState(res.state);
      if (res?.user) setCurrentUser(res.user);
      setLoginShopName("");
      setLoginPassword("");
    } catch (err) {
      setLoginError(err.message || "Invalid Shop Name or Password.");
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.logoutShop();
    } catch {
    }
    clearClientSession("");
  };

  const currencySymbol = "₹";
  const lowStockThreshold = 10;

  const handleAuthError = (err) => {
    if (err?.status === 401) {
      clearClientSession("Session expired. Please sign in again.");
    } else if (err?.message) {
      showToast(err.message);
    }
  };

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

  const handleSaveProduct = async (entry, existingId) => {
    if (existingId === null) {
      const newProduct = { ...entry, id: Date.now() };
      setProducts((prev) => [newProduct, ...prev]);
      showToast(`Added "${entry.name}" to catalog`);
      api.createProduct(newProduct).catch(handleAuthError);
    } else {
      setProducts((prev) =>
        prev.map((p) => (p.id === existingId ? { ...entry, id: existingId } : p))
      );
      showToast(`Saved "${entry.name}"`);
      api.updateProduct(existingId, entry).catch(handleAuthError);
    }
    setDrawerOpen(false);
    setEditingProductId(null);
  };

  const handleDeleteProduct = (id) => {
    const target = products.find((p) => p.id === id);
    setProducts((prev) => prev.filter((p) => p.id !== id));
    setDrawerOpen(false);
    setEditingProductId(null);
    if (target) {
      showToast(`Removed "${target.name}" from catalog`);
    }
    api.deleteProduct(id).catch(handleAuthError);
  };

  const handleAdjustStock = (productId, delta) => {
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id !== productId) return p;
        const nextStock = Math.max(0, p.stock + delta);
        let nextStatus = p.status;
        if (p.status !== "Draft") {
          nextStatus =
            nextStock === 0
              ? "Out of Stock"
              : nextStock <= lowStockThreshold
                ? "Low Stock"
                : "Active";
        }
        return { ...p, stock: nextStock, status: nextStatus };
      })
    );
    const target = products.find((p) => p.id === productId);
    if (target) {
      const nextStock = Math.max(0, target.stock + delta);
      showToast(`${target.name} stock updated to ${nextStock}`);
    }
    api.adjustStock(productId, delta).catch(handleAuthError);
  };

  const handleUpdatePrice = (productId, cost, retail) => {
    setProducts((prev) => prev.map((p) => (p.id === productId ? { ...p, cost, retail } : p)));
    api.updatePrice(productId, cost, retail).catch(handleAuthError);
  };

  const handleApplyCollectionAdjustment = (category, pctChange) => {
    const factor = 1 + pctChange / 100;
    setProducts((prev) =>
      prev.map((p) => {
        if (category !== "All" && p.category !== category) return p;
        const nextRetail = Math.max(0, Math.round(p.retail * factor * 100) / 100);
        return { ...p, retail: nextRetail };
      })
    );
    const scopeLabel = category === "All" ? "all collections" : category;
    showToast(
      `Applied ${pctChange > 0 ? `+${pctChange}` : pctChange}% retail adjustment to ${scopeLabel}`
    );
    api.bulkPriceAdjust(category, pctChange).catch(handleAuthError);
  };

  const handleChangeDraftItems = (nextOrUpdater) => {
    setDraftItems((prev) => {
      const next = typeof nextOrUpdater === "function" ? nextOrUpdater(prev) : nextOrUpdater;
      api.saveDraft(next).catch(handleAuthError);
      return next;
    });
  };

  const handleGenerateInvoice = async (customer, phone, discountPct = 0, paymentMethod = "Cash") => {
    const nums = invoices
      .map((inv) => {
        const match = inv.id.match(/(\d+)$/);
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter((n) => !Number.isNaN(n));
    const maxNum = nums.length > 0 ? Math.max(...nums) : 41;
    const newId = `INV-2026-${String(maxNum + 1).padStart(3, "0")}`;
    const today = new Date();
    const due = new Date(today.getTime() + 14 * 24 * 60 * 60 * 1000);
    const formatOpts = { month: "short", day: "2-digit", year: "numeric" };
    const newInvoice = {
      id: newId,
      customer,
      phone,
      discountPct,
      paymentMethod,
      date: today.toLocaleDateString("en-US", formatOpts),
      time: today.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true }),
      due: due.toLocaleDateString("en-US", formatOpts),
      status: "Pending",
      items: draftItems.map((i) => ({ ...i }))
    };
    setInvoices((prev) => [newInvoice, ...prev]);
    setProducts((prev) =>
      prev.map((p) => {
        const billedQty = draftItems.reduce((sum, item) => {
          const match = item.productId
            ? item.productId === p.id
            : item.sku === p.sku && item.name === p.name;
          return match ? sum + item.qty : sum;
        }, 0);
        if (billedQty <= 0) return p;
        const nextStock = Math.max(0, p.stock - billedQty);
        let nextStatus = p.status;
        if (nextStock === 0) nextStatus = "Out of Stock";
        else if (nextStock <= lowStockThreshold) nextStatus = "Low Stock";
        else if (p.status === "Out of Stock" || p.status === "Low Stock") nextStatus = "Active";
        return { ...p, stock: nextStock, status: nextStatus };
      })
    );
    setSelectedInvoiceId(newId);
    showToast(`Generated ${newId} for ${customer}`);
    api
      .createInvoice({ customer, phone, discountPct, paymentMethod, items: draftItems })
      .then((res) => {
        if (res?.invoice?.id) setSelectedInvoiceId(res.invoice.id);
      })
      .catch(handleAuthError);
  };

  const handleUpdateInvoice = (invoiceId, customer, phone, discountPct = 0, paymentMethod = "Cash") => {
    const now = new Date();
    const editedTime = now.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
    setInvoices((prev) =>
      prev.map((inv) =>
        inv.id === invoiceId
          ? {
            ...inv,
            customer,
            phone,
            discountPct,
            paymentMethod,
            items: draftItems.map((i) => ({ ...i })),
            editedAt: now.getTime(),
            editedTime
          }
          : inv
      )
    );
    setSelectedInvoiceId(invoiceId);
    showToast(`Updated ${invoiceId}`);
    api
      .updateInvoice(invoiceId, { customer, phone, discountPct, paymentMethod, items: draftItems })
      .catch(handleAuthError);
  };

  const handleDeleteInvoice = (invoiceId) => {
    setInvoices((prev) => {
      const next = prev.filter((inv) => inv.id !== invoiceId);
      if (selectedInvoiceId === invoiceId) {
        setSelectedInvoiceId(next[0]?.id || null);
      }
      return next;
    });
    showToast(`Deleted ${invoiceId}`);
    api.deleteInvoice(invoiceId).catch(handleAuthError);
  };

  const handleToggleInvoiceStatus = (invoiceId) => {
    let nextStatus = "Paid";
    setInvoices((prev) =>
      prev.map((inv) => {
        if (inv.id !== invoiceId) return inv;
        nextStatus = inv.status === "Paid" ? "Pending" : "Paid";
        return { ...inv, status: nextStatus };
      })
    );
    showToast(`${invoiceId} marked as ${nextStatus}`);
    api.toggleInvoiceStatus(invoiceId, nextStatus).catch(handleAuthError);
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

  const handleImportBackup = (data) => {
    if (Array.isArray(data?.products)) setProducts(data.products);
    if (Array.isArray(data?.invoices)) {
      setInvoices(data.invoices);
      setSelectedInvoiceId(data.invoices[0]?.id || null);
    }
    if (data?.brand && typeof data.brand === "object") setBrand(data.brand);
    if (data?.gstSettings && typeof data.gstSettings === "object") setGstSettings(data.gstSettings);
    showToast("Restored data from backup");
    api.importBackup(data).catch(handleAuthError);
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
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm p-7 space-y-6">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded bg-light-primary text-light-on-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                storefront
              </span>
            </span>
            <div>
              <h1 className="font-headline text-title-lg text-light-on-surface">
                {loginShopName.trim() || brand?.name || "Folio"} — Shop Login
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

            {loginError && (
              <div className="p-3 rounded bg-light-error-container text-on-error-container text-body-sm">
                {loginError}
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
        </div>
      </div>
    );
  }

  // 2. Per-Shop UI Block Screen (Reconnection Payment QR Scanner)
  if (currentUser?.blocked) {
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
          className={`px-4 py-2 text-center text-body-sm font-label flex items-center justify-center gap-2 ${BANNER_STYLES[uiConfig.banner.tone] || BANNER_STYLES.info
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
        onSelectTab={setActiveTab}
        brand={{ ...brand, name: activeShopName }}
        onUpdateBrand={(nextBrand) => {
          setBrand(nextBrand);
          showToast(`Updated brand to "${nextBrand.name}"`);
          api.updateBrand(nextBrand).catch(handleAuthError);
        }}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onPrimaryAction={handlePrimaryAction}
        visibleTabs={{ catalog: true, inventory: true, pricing: true, billing: true }}
        showPrimaryAction={true}
        showBrandCustomizer={true}
        primaryActionLabel={uiConfig?.storefront?.primaryActionLabel}
        readOnlyMode={false}
        currentUser={currentUser}
        onLogout={handleLogout}
      />

      <main className="flex-1 w-full max-w-7xl mx-auto px-page-margin py-gutter-xl pb-24">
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
            onAdjustStock={handleAdjustStock}
            onEditProduct={handleEditProduct}
            currencySymbol={currencySymbol}
            lowStockThreshold={lowStockThreshold}
          />
        )}

        {activeTab === "pricing" && (
          <PricingView
            products={products}
            onUpdatePrice={handleUpdatePrice}
            onApplyCollectionAdjustment={handleApplyCollectionAdjustment}
            currencySymbol={currencySymbol}
          />
        )}

        {activeTab === "billing" && (
          <BillingView
            products={products}
            invoices={invoices}
            draftItems={draftItems}
            onChangeDraftItems={handleChangeDraftItems}
            onGenerateInvoice={handleGenerateInvoice}
            onUpdateInvoice={handleUpdateInvoice}
            onDeleteInvoice={handleDeleteInvoice}
            onToggleInvoiceStatus={handleToggleInvoiceStatus}
            selectedInvoiceId={selectedInvoiceId}
            onSelectInvoice={setSelectedInvoiceId}
            onShowToast={showToast}
            customerInputRef={customerInputRef}
            brandName={activeShopName}
            gstSettings={gstSettings}
            onUpdateGstSettings={(nextGst) => {
              setGstSettings(nextGst);
              showToast("Updated GST settings");
              api.updateGst(nextGst).catch(handleAuthError);
            }}
          />
        )}
      </main>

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
    </div>
  );
}
