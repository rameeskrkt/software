import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api } from "../utils/api";
import {
  advanceHighWaterClock,
  clearOfflineSession,
  countPendingMutations,
  enqueueMutation,
  getMonotonicClientNow,
  getPendingMutations,
  loadActiveOfflineSession,
  removePendingMutation,
  saveShopSnapshot
} from "../utils/offlineStore";

const DEFAULT_BRAND = {
  name: "Barkuva",
  icon: "inventory_2",
  logoImage: "",
  logoBg: "#A04533",
  tagline: "Product Catalog & Billing",
  customized: false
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
    visibleTabs: { catalog: true, inventory: true, pricing: true, billing: true },
    defaultTab: "catalog",
    showPrimaryAction: true,
    showBrandCustomizer: true,
    showBackendLink: false
  },
  banner: { enabled: false, text: "", tone: "info" },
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
      "Manage SKUs, unit costs, retail pricing, and stock levels across your categories.",
    primaryActionLabel: ""
  },
  remoteCommand: null
};

const initialState = {
  authChecked: false,
  currentUser: null,
  loginError: "",
  loginBusy: false,
  isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
  offlineMode: false,
  pendingSyncCount: 0,
  syncing: false,
  effectiveNow: Date.now(),
  lastSyncedAt: null,
  activeTab: "catalog",
  products: [],
  invoices: [],
  draftItems: [],
  brand: DEFAULT_BRAND,
  gstSettings: DEFAULT_GST,
  uiConfig: DEFAULT_UI_CONFIG,
  selectedInvoiceId: null,
  lastCommandNonce: null,
  toastMsg: null
};

export function isShopBlockedEffective(user, effectiveNowMs = Date.now()) {
  if (!user) return false;
  if (user.blocked) return true;
  if (user.paymentBlockAt) {
    const blockTs = Date.parse(user.paymentBlockAt);
    if (Number.isFinite(blockTs) && effectiveNowMs >= blockTs) {
      return true;
    }
  }
  return false;
}

function replayQueuedOperation(op, args) {
  switch (op) {
    case "createProduct":
      return api.createProduct(args.product);
    case "updateProduct":
      return api.updateProduct(args.id, args.product);
    case "deleteProduct":
      return api.deleteProduct(args.id);
    case "adjustStock":
      return api.adjustStock(args.productId, args.delta);
    case "updatePrice":
      return api.updatePrice(args.productId, args.cost, args.retail);
    case "bulkPriceAdjust":
      return api.bulkPriceAdjust(args.category, args.pctChange);
    case "saveDraft":
      return api.saveDraft(args.items);
    case "createInvoice":
      return api.createInvoice(args.payload);
    case "updateInvoice":
      return api.updateInvoice(args.invoiceId, args.payload);
    case "deleteInvoice":
      return api.deleteInvoice(args.invoiceId);
    case "toggleInvoiceStatus":
      return api.toggleInvoiceStatus(args.invoiceId, args.nextStatus);
    case "updateBrand":
      return api.updateBrand(args.brand);
    case "updateGst":
      return api.updateGst(args.gstSettings);
    case "importBackup":
      return api.importBackup(args.data);
    default:
      return Promise.resolve({ ok: true });
  }
}

async function persistSnapshotFromState(getState, serverTime = 0) {
  const sf = getState().storefront;
  if (!sf?.currentUser?.id) return;
  await saveShopSnapshot(sf.currentUser.id, {
    user: sf.currentUser,
    products: sf.products,
    invoices: sf.invoices,
    draftItems: sf.draftItems,
    brand: sf.brand,
    gstSettings: sf.gstSettings,
    uiConfig: sf.uiConfig,
    serverTime
  });
}

function isOfflineOrTransientError(err) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (!err?.status) return true;
  return err.status >= 502 && err.status <= 504;
}

let activeSyncPromise = null;

async function flushQueueInternal(shopId, dispatch, getState) {
  if (!shopId) return { flushed: 0, remaining: 0, networkFailed: false };
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const queue = await getPendingMutations(shopId);
    if (queue.length === 0) {
      dispatch(setSyncState({ syncing: false, pendingSyncCount: 0 }));
      return { flushed: 0, remaining: 0, networkFailed: false };
    }

    dispatch(setSyncState({ syncing: true, pendingSyncCount: queue.length }));
    let flushed = 0;

    for (let i = 0; i < queue.length; i++) {
      const entry = queue[i];
      try {
        await replayQueuedOperation(entry.op, entry.args);
        await removePendingMutation(entry.seqId);
        flushed += 1;
        const remaining = await countPendingMutations(shopId);
        dispatch(setSyncState({ syncing: remaining > 0, pendingSyncCount: remaining }));
      } catch (err) {
        const remaining = await countPendingMutations(shopId);
        if (isOfflineOrTransientError(err)) {
          dispatch(
            setSyncState({
              syncing: false,
              pendingSyncCount: remaining,
              isOnline: false,
              offlineMode: true
            })
          );
          return { flushed, remaining, networkFailed: true };
        }
        if (err.status === 401) {
          dispatch(setSyncState({ syncing: false, pendingSyncCount: remaining, isOnline: true }));
          dispatch(sessionExpired("Session expired. Please sign in again to finish syncing."));
          return { flushed, remaining, networkFailed: false, authFailed: true };
        }
        if (err.status === 403) {
          dispatch(setSyncState({ syncing: false, pendingSyncCount: remaining, isOnline: true }));
          dispatch(setToast(err.message || "Shop access is blocked."));
          return { flushed, remaining, networkFailed: false, blocked: true };
        }
        // Drop invalid/stale item (e.g., 404/400 on already deleted entity) so queue doesn't stall
        await removePendingMutation(entry.seqId);
      }
    }

    const finalRemaining = await countPendingMutations(shopId);
    dispatch(
      setSyncState({
        syncing: false,
        pendingSyncCount: finalRemaining,
        isOnline: true,
        offlineMode: false
      })
    );
    await persistSnapshotFromState(getState);
    return { flushed, remaining: finalRemaining, networkFailed: false };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

async function performMutation(dispatch, getState, op, args, onSuccess) {
  await persistSnapshotFromState(getState);
  const shopId = getState().storefront.currentUser?.id;
  if (!shopId) return null;

  const isOnlineNow = typeof navigator === "undefined" ? true : navigator.onLine;
  const queuedBefore = await countPendingMutations(shopId);

  if (!isOnlineNow || queuedBefore > 0) {
    const nextCount = await enqueueMutation(shopId, op, args);
    dispatch(
      setSyncState({
        pendingSyncCount: nextCount,
        isOnline: isOnlineNow,
        offlineMode: !isOnlineNow
      })
    );
    if (isOnlineNow) {
      dispatch(syncOfflineQueueThunk({ silent: true }));
    }
    return null;
  }

  try {
    const res = await replayQueuedOperation(op, args);
    dispatch(setSyncState({ isOnline: true, offlineMode: false, lastSyncedAt: Date.now() }));
    onSuccess?.(res);
    await persistSnapshotFromState(getState);
    return res;
  } catch (err) {
    if (isOfflineOrTransientError(err)) {
      const nextCount = await enqueueMutation(shopId, op, args);
      dispatch(
        setSyncState({
          pendingSyncCount: nextCount,
          isOnline: false,
          offlineMode: true
        })
      );
      return null;
    }
    if (err.status === 401) {
      dispatch(sessionExpired("Session expired. Please sign in again."));
    } else if (err.status === 403) {
      dispatch(setToast(err.message || "Shop access is blocked."));
      dispatch(fetchStorefrontState());
    } else if (err.message) {
      dispatch(setToast(err.message));
    }
    return null;
  }
}

export const tickEffectiveClockThunk = createAsyncThunk(
  "storefront/tickClock",
  async (serverTimeMs = 0) => {
    return advanceHighWaterClock(serverTimeMs);
  }
);

export const receiveSseStateThunk = createAsyncThunk(
  "storefront/receiveSseState",
  async (serverState, { dispatch, getState }) => {
    dispatch(applyServerState(serverState));
    const sf = getState().storefront;
    const targetShopId = serverState?.myShop?.id || sf.currentUser?.id;
    if (targetShopId) {
      await saveShopSnapshot(targetShopId, {
        user: serverState?.myShop || sf.currentUser,
        products: sf.products,
        invoices: sf.invoices,
        draftItems: sf.draftItems,
        brand: sf.brand,
        gstSettings: sf.gstSettings,
        uiConfig: sf.uiConfig,
        serverTime: serverState?.serverTime || 0
      });
    }
  }
);

export const checkShopSession = createAsyncThunk(
  "storefront/checkShopSession",
  async (_, { dispatch }) => {
    const loadOfflineFallback = async () => {
      const offline = await loadActiveOfflineSession();
      if (offline?.snapshot?.user) {
        return {
          online: false,
          authenticated: true,
          offlineSession: offline
        };
      }
      return { online: false, authenticated: false, effectiveNow: getMonotonicClientNow() };
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return loadOfflineFallback();
    }

    try {
      const session = await api.getShopSession(3500);
      const effectiveNow = await advanceHighWaterClock(session?.serverTime || 0);
      if (session?.authenticated && session?.user?.id) {
        const pendingCount = await countPendingMutations(session.user.id);
        return {
          online: true,
          authenticated: true,
          user: session.user,
          pendingCount,
          effectiveNow
        };
      }
      return { online: true, authenticated: false, effectiveNow };
    } catch (err) {
      if (isOfflineOrTransientError(err)) {
        return loadOfflineFallback();
      }
      dispatch(setSyncState({ isOnline: true }));
      return { online: true, authenticated: false, effectiveNow: getMonotonicClientNow() };
    }
  }
);

export const completeEmailLoginThunk = createAsyncThunk(
  "storefront/completeEmailLogin",
  async ({ requestId, token }, { dispatch, rejectWithValue }) => {
    try {
      const res = await api.completeEmailLogin(requestId, token);
      const effectiveNow = await advanceHighWaterClock(res?.state?.serverTime || 0);
      if (res?.user?.id && res?.state) {
        await saveShopSnapshot(res.user.id, {
          user: res.user,
          ...res.state,
          serverTime: res.state.serverTime || effectiveNow
        });
        const pending = await countPendingMutations(res.user.id);
        dispatch(setSyncState({ pendingSyncCount: pending, isOnline: true, offlineMode: false }));
        if (pending > 0) {
          dispatch(syncOfflineQueueThunk({ silent: false }));
        }
      }
      return { ...res, effectiveNow };
    } catch (err) {
      return rejectWithValue(err.message || "Could not complete email login.");
    }
  }
);

export const loginShopThunk = createAsyncThunk(
  "storefront/loginShop",
  async ({ shopName, password }, { dispatch, getState, rejectWithValue }) => {
    try {
      const res = await api.loginShop(shopName, password);
      const effectiveNow = await advanceHighWaterClock(res?.state?.serverTime || 0);
      if (res?.user?.id && res?.state) {
        await saveShopSnapshot(res.user.id, {
          user: res.user,
          ...res.state,
          serverTime: res.state.serverTime || effectiveNow
        });
        const pending = await countPendingMutations(res.user.id);
        dispatch(setSyncState({ pendingSyncCount: pending, isOnline: true, offlineMode: false }));
        if (pending > 0) {
          dispatch(syncOfflineQueueThunk({ silent: false }));
        }
      }
      return { ...res, effectiveNow };
    } catch (err) {
      // Allow offline sign-in if the exact same shop was already cached? No—cannot verify scrypt password offline safely.
      const msg = err.message || "Invalid Shop Name or Password.";
      return rejectWithValue(
        !err?.status && !(typeof navigator !== "undefined" ? navigator.onLine : true)
          ? "Internet required for first-time sign in."
          : msg
      );
    }
  }
);

export const logoutShopThunk = createAsyncThunk(
  "storefront/logoutShop",
  async (_, { getState }) => {
    const shopId = getState().storefront.currentUser?.id;
    try {
      await api.logoutShop();
    } catch {
    }
    if (shopId) {
      await clearOfflineSession(shopId);
    }
  }
);

export const syncOfflineQueueThunk = createAsyncThunk(
  "storefront/syncOfflineQueue",
  async ({ silent = false } = {}, { dispatch, getState }) => {
    const shopId = getState().storefront.currentUser?.id;
    if (!shopId) return { flushed: 0, remaining: 0 };
    const result = await flushQueueInternal(shopId, dispatch, getState);
    if (result.flushed > 0) {
      if (!silent) {
        dispatch(
          setToast(
            `Synced ${result.flushed} offline change${result.flushed === 1 ? "" : "s"} to server`
          )
        );
      }
      // Refresh full state cleanly once queue is empty
      if (result.remaining === 0 && !result.authFailed) {
        dispatch(fetchStorefrontState());
      }
    }
    return result;
  }
);

export const fetchStorefrontState = createAsyncThunk(
  "storefront/fetchState",
  async (_, { dispatch, getState, rejectWithValue }) => {
    const shopId = getState().storefront.currentUser?.id;
    if (shopId && (typeof navigator === "undefined" || navigator.onLine)) {
      const syncRes = await flushQueueInternal(shopId, dispatch, getState);
      if (syncRes.authFailed || syncRes.networkFailed) {
        return rejectWithValue("Offline or session expired");
      }
    }

    try {
      const data = await api.getState();
      const effectiveNow = await advanceHighWaterClock(data?.serverTime || 0);
      const targetShopId = data?.myShop?.id || shopId;
      if (targetShopId) {
        await saveShopSnapshot(targetShopId, {
          user: data?.myShop || getState().storefront.currentUser,
          products: data.products,
          invoices: data.invoices,
          draftItems: data.draftItems,
          brand: data.brand,
          gstSettings: data.gstSettings,
          uiConfig: data.uiConfig,
          serverTime: data.serverTime || effectiveNow
        });
      }
      return { ...data, effectiveNow };
    } catch (err) {
      if (err?.status === 401) {
        dispatch(sessionExpired("Session expired. Please sign in again."));
      } else if (!err?.status) {
        dispatch(setSyncState({ isOnline: false, offlineMode: true }));
      }
      return rejectWithValue(err.message || "Failed to load state");
    }
  }
);

export const saveProductThunk = createAsyncThunk(
  "storefront/saveProduct",
  async ({ entry, existingId }, { dispatch, getState }) => {
    if (existingId === null) {
      const newProduct = { ...entry, id: Date.now() };
      dispatch(upsertProductLocal({ product: newProduct, isNew: true }));
      dispatch(setToast(`Added "${entry.name}" to catalog`));
      await performMutation(dispatch, getState, "createProduct", { product: newProduct });
    } else {
      const updated = { ...entry, id: existingId };
      dispatch(upsertProductLocal({ product: updated, isNew: false }));
      dispatch(setToast(`Saved "${entry.name}"`));
      await performMutation(dispatch, getState, "updateProduct", {
        id: existingId,
        product: entry
      });
    }
  }
);

export const deleteProductThunk = createAsyncThunk(
  "storefront/deleteProduct",
  async (id, { dispatch, getState }) => {
    const target = getState().storefront.products.find((p) => p.id === id);
    dispatch(removeProductLocal(id));
    if (target) {
      dispatch(setToast(`Removed "${target.name}" from catalog`));
    }
    await performMutation(dispatch, getState, "deleteProduct", { id });
  }
);

export const adjustStockThunk = createAsyncThunk(
  "storefront/adjustStock",
  async ({ productId, delta }, { dispatch, getState }) => {
    const target = getState().storefront.products.find((p) => p.id === productId);
    dispatch(adjustStockLocal({ productId, delta }));
    if (target) {
      const nextStock = Math.max(0, target.stock + delta);
      dispatch(setToast(`${target.name} stock updated to ${nextStock}`));
    }
    await performMutation(dispatch, getState, "adjustStock", { productId, delta });
  }
);

export const updatePriceThunk = createAsyncThunk(
  "storefront/updatePrice",
  async ({ productId, cost, retail }, { dispatch, getState }) => {
    dispatch(updatePriceLocal({ productId, cost, retail }));
    await performMutation(dispatch, getState, "updatePrice", { productId, cost, retail });
  }
);

export const bulkPriceAdjustThunk = createAsyncThunk(
  "storefront/bulkPriceAdjust",
  async ({ category, pctChange }, { dispatch, getState }) => {
    dispatch(bulkPriceLocal({ category, pctChange }));
    const scopeLabel = category === "All" ? "all categories" : category;
    dispatch(
      setToast(
        `Applied ${pctChange > 0 ? `+${pctChange}` : pctChange}% retail adjustment to ${scopeLabel}`
      )
    );
    await performMutation(dispatch, getState, "bulkPriceAdjust", { category, pctChange });
  }
);

export const saveDraftThunk = createAsyncThunk(
  "storefront/saveDraft",
  async (nextOrUpdater, { dispatch, getState }) => {
    const prev = getState().storefront.draftItems;
    const next = typeof nextOrUpdater === "function" ? nextOrUpdater(prev) : nextOrUpdater;
    dispatch(setDraftItemsLocal(next));
    await performMutation(dispatch, getState, "saveDraft", { items: next });
  }
);

export const generateInvoiceThunk = createAsyncThunk(
  "storefront/generateInvoice",
  async ({ customer, phone, discountPct = 0, paymentMethod = "Cash" }, { dispatch, getState }) => {
    const { invoices, draftItems, currentUser, effectiveNow } = getState().storefront;
    if (isShopBlockedEffective(currentUser, effectiveNow)) {
      dispatch(setToast("Reconnection payment required before creating new bills."));
      return;
    }

    const nums = invoices
      .map((inv) => {
        const match = String(inv.id).match(/(\d+)$/);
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

    dispatch(addInvoiceAndDeductStockLocal(newInvoice));
    dispatch(setToast(`Generated ${newId} for ${customer}`));

    await performMutation(
      dispatch,
      getState,
      "createInvoice",
      {
        payload: {
          clientId: newId,
          customer,
          phone,
          discountPct,
          paymentMethod,
          items: draftItems
        }
      },
      (res) => {
        if (res?.invoice?.id) dispatch(setSelectedInvoiceId(res.invoice.id));
      }
    );
  }
);

export const updateInvoiceThunk = createAsyncThunk(
  "storefront/updateInvoice",
  async ({ invoiceId, customer, phone, discountPct = 0, paymentMethod = "Cash" }, { dispatch, getState }) => {
    const { draftItems } = getState().storefront;
    const now = new Date();
    const editedTime = now.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
    dispatch(
      updateInvoiceLocal({
        invoiceId,
        customer,
        phone,
        discountPct,
        paymentMethod,
        items: draftItems.map((i) => ({ ...i })),
        editedAt: now.getTime(),
        editedTime
      })
    );
    dispatch(setToast(`Updated ${invoiceId}`));
    await performMutation(dispatch, getState, "updateInvoice", {
      invoiceId,
      payload: { customer, phone, discountPct, paymentMethod, items: draftItems }
    });
  }
);

export const deleteInvoiceThunk = createAsyncThunk(
  "storefront/deleteInvoice",
  async (invoiceId, { dispatch, getState }) => {
    dispatch(removeInvoiceLocal(invoiceId));
    dispatch(setToast(`Deleted ${invoiceId}`));
    await performMutation(dispatch, getState, "deleteInvoice", { invoiceId });
  }
);

export const toggleInvoiceStatusThunk = createAsyncThunk(
  "storefront/toggleInvoiceStatus",
  async (invoiceId, { dispatch, getState }) => {
    const inv = getState().storefront.invoices.find((i) => i.id === invoiceId);
    const nextStatus = inv?.status === "Paid" ? "Pending" : "Paid";
    dispatch(setInvoiceStatusLocal({ invoiceId, status: nextStatus }));
    dispatch(setToast(`${invoiceId} marked as ${nextStatus}`));
    await performMutation(dispatch, getState, "toggleInvoiceStatus", { invoiceId, nextStatus });
  }
);

export const updateBrandThunk = createAsyncThunk(
  "storefront/updateBrand",
  async (nextBrand, { dispatch, getState }) => {
    dispatch(setBrandLocal(nextBrand));
    dispatch(setToast(nextBrand.name ? `Updated brand to "${nextBrand.name}"` : "Updated brand logo"));
    await performMutation(dispatch, getState, "updateBrand", { brand: nextBrand });
  }
);

export const updateGstThunk = createAsyncThunk(
  "storefront/updateGst",
  async (nextGst, { dispatch, getState }) => {
    dispatch(setGstLocal(nextGst));
    dispatch(setToast("Updated GST settings"));
    await performMutation(dispatch, getState, "updateGst", { gstSettings: nextGst });
  }
);

export const importBackupThunk = createAsyncThunk(
  "storefront/importBackup",
  async (data, { dispatch, getState }) => {
    dispatch(applyBackupLocal(data));
    dispatch(setToast("Restored data from backup"));
    await performMutation(dispatch, getState, "importBackup", { data });
  }
);

function applyServerPayload(state, serverState, { preservePendingData = false } = {}) {
  if (!serverState) return;
  if (serverState.myShop) state.currentUser = serverState.myShop;
  if (serverState.serverTime) {
    state.effectiveNow = Math.max(state.effectiveNow || 0, Number(serverState.serverTime) || 0);
  }
  if (serverState.uiConfig) {
    state.uiConfig = serverState.uiConfig;
    const cmd = serverState.uiConfig.remoteCommand;
    if (cmd?.nonce && cmd.nonce !== state.lastCommandNonce) {
      const isFirstLoad = state.lastCommandNonce === null;
      state.lastCommandNonce = cmd.nonce;
      if (!isFirstLoad) {
        if (cmd.type === "switch_tab" && cmd.payload?.tab) {
          state.activeTab = cmd.payload.tab;
        } else if (cmd.type === "toast" && cmd.payload?.message) {
          state.toastMsg = cmd.payload.message;
        }
      }
    }
  }

  if (preservePendingData && state.pendingSyncCount > 0) {
    return;
  }

  if (Array.isArray(serverState.products)) state.products = serverState.products;
  if (Array.isArray(serverState.invoices)) {
    state.invoices = serverState.invoices;
    const stillValid = serverState.invoices.some((i) => i.id === state.selectedInvoiceId);
    if (!stillValid) {
      state.selectedInvoiceId = serverState.invoices[0]?.id || null;
    }
  }
  if (Array.isArray(serverState.draftItems)) state.draftItems = serverState.draftItems;
  if (serverState.brand) state.brand = serverState.brand;
  if (serverState.gstSettings) state.gstSettings = serverState.gstSettings;
}

const storefrontSlice = createSlice({
  name: "storefront",
  initialState,
  reducers: {
    setActiveTab(state, action) {
      state.activeTab = action.payload;
    },
    setSelectedInvoiceId(state, action) {
      state.selectedInvoiceId = action.payload;
    },
    setToast(state, action) {
      state.toastMsg = action.payload;
    },
    clearToast(state) {
      state.toastMsg = null;
    },
    clearLoginError(state) {
      state.loginError = "";
    },
    setSyncState(state, action) {
      Object.assign(state, action.payload || {});
    },
    applyServerState(state, action) {
      applyServerPayload(state, action.payload, { preservePendingData: true });
      state.isOnline = true;
      state.offlineMode = false;
      state.lastSyncedAt = Date.now();
    },
    sessionExpired(state, action) {
      state.currentUser = null;
      state.products = [];
      state.invoices = [];
      state.draftItems = [];
      state.selectedInvoiceId = null;
      state.offlineMode = false;
      if (action.payload) state.loginError = action.payload;
    },
    upsertProductLocal(state, action) {
      const { product, isNew } = action.payload;
      if (isNew) {
        state.products = [product, ...state.products];
      } else {
        state.products = state.products.map((p) => (p.id === product.id ? product : p));
      }
    },
    removeProductLocal(state, action) {
      state.products = state.products.filter((p) => p.id !== action.payload);
    },
    adjustStockLocal(state, action) {
      const { productId, delta } = action.payload;
      state.products = state.products.map((p) => {
        if (p.id !== productId) return p;
        const nextStock = Math.max(0, p.stock + delta);
        let nextStatus = p.status;
        if (p.status !== "Draft") {
          nextStatus = nextStock === 0 ? "Out of Stock" : nextStock <= 10 ? "Low Stock" : "Active";
        }
        return { ...p, stock: nextStock, status: nextStatus };
      });
    },
    updatePriceLocal(state, action) {
      const { productId, cost, retail } = action.payload;
      state.products = state.products.map((p) =>
        p.id === productId ? { ...p, cost, retail } : p
      );
    },
    bulkPriceLocal(state, action) {
      const { category, pctChange } = action.payload;
      const factor = 1 + pctChange / 100;
      state.products = state.products.map((p) => {
        if (category !== "All" && p.category !== category) return p;
        return { ...p, retail: Math.max(0, Math.round(p.retail * factor * 100) / 100) };
      });
    },
    setDraftItemsLocal(state, action) {
      state.draftItems = action.payload;
    },
    addInvoiceAndDeductStockLocal(state, action) {
      const newInvoice = action.payload;
      state.invoices = [newInvoice, ...state.invoices];
      state.products = state.products.map((p) => {
        const billedQty = state.draftItems.reduce((sum, item) => {
          const match = item.productId
            ? item.productId === p.id
            : item.sku === p.sku && item.name === p.name;
          return match ? sum + item.qty : sum;
        }, 0);
        if (billedQty <= 0) return p;
        const nextStock = Math.max(0, p.stock - billedQty);
        let nextStatus = p.status;
        if (nextStock === 0) nextStatus = "Out of Stock";
        else if (nextStock <= 10) nextStatus = "Low Stock";
        else if (p.status === "Out of Stock" || p.status === "Low Stock") nextStatus = "Active";
        return { ...p, stock: nextStock, status: nextStatus };
      });
      state.selectedInvoiceId = newInvoice.id;
    },
    updateInvoiceLocal(state, action) {
      const { invoiceId, customer, phone, discountPct, paymentMethod, items, editedAt, editedTime } =
        action.payload;
      state.invoices = state.invoices.map((inv) =>
        inv.id === invoiceId
          ? { ...inv, customer, phone, discountPct, paymentMethod, items, editedAt, editedTime }
          : inv
      );
      state.selectedInvoiceId = invoiceId;
    },
    removeInvoiceLocal(state, action) {
      const next = state.invoices.filter((inv) => inv.id !== action.payload);
      state.invoices = next;
      if (state.selectedInvoiceId === action.payload) {
        state.selectedInvoiceId = next[0]?.id || null;
      }
    },
    setInvoiceStatusLocal(state, action) {
      const { invoiceId, status } = action.payload;
      state.invoices = state.invoices.map((inv) =>
        inv.id === invoiceId ? { ...inv, status } : inv
      );
    },
    setBrandLocal(state, action) {
      state.brand = action.payload;
    },
    setGstLocal(state, action) {
      state.gstSettings = action.payload;
    },
    applyBackupLocal(state, action) {
      const data = action.payload;
      if (Array.isArray(data?.products)) state.products = data.products;
      if (Array.isArray(data?.invoices)) {
        state.invoices = data.invoices;
        state.selectedInvoiceId = data.invoices[0]?.id || null;
      }
      if (data?.brand && typeof data.brand === "object") state.brand = data.brand;
      if (data?.gstSettings && typeof data.gstSettings === "object") {
        state.gstSettings = data.gstSettings;
      }
    }
  },
  extraReducers: (builder) => {
    builder
      .addCase(tickEffectiveClockThunk.fulfilled, (state, action) => {
        if (action.payload) {
          state.effectiveNow = Math.max(state.effectiveNow || 0, action.payload);
        }
      })
      .addCase(checkShopSession.fulfilled, (state, action) => {
        state.authChecked = true;
        const p = action.payload;
        if (!p) return;
        state.isOnline = Boolean(p.online);
        if (p.offlineSession?.snapshot) {
          const snap = p.offlineSession.snapshot;
          state.offlineMode = true;
          state.pendingSyncCount = p.offlineSession.pendingCount || 0;
          state.effectiveNow = p.offlineSession.effectiveNow || Date.now();
          applyServerPayload(state, {
            myShop: snap.user,
            products: snap.products,
            invoices: snap.invoices,
            draftItems: snap.draftItems,
            brand: snap.brand,
            gstSettings: snap.gstSettings,
            uiConfig: snap.uiConfig
          });
        } else if (p.authenticated && p.user) {
          state.offlineMode = false;
          state.currentUser = p.user;
          state.pendingSyncCount = p.pendingCount || 0;
          if (p.effectiveNow) state.effectiveNow = p.effectiveNow;
        }
      })
      .addCase(checkShopSession.rejected, (state) => {
        state.authChecked = true;
      })
      .addCase(completeEmailLoginThunk.pending, (state) => {
        state.loginBusy = true;
        state.loginError = "";
      })
      .addCase(completeEmailLoginThunk.fulfilled, (state, action) => {
        state.loginBusy = false;
        state.isOnline = true;
        state.offlineMode = false;
        if (action.payload?.effectiveNow) state.effectiveNow = action.payload.effectiveNow;
        if (action.payload?.state) applyServerPayload(state, action.payload.state);
        if (action.payload?.user) state.currentUser = action.payload.user;
      })
      .addCase(completeEmailLoginThunk.rejected, (state, action) => {
        state.loginBusy = false;
        state.loginError = action.payload || "Could not complete email login.";
      })
      .addCase(loginShopThunk.pending, (state) => {
        state.loginBusy = true;
        state.loginError = "";
      })
      .addCase(loginShopThunk.fulfilled, (state, action) => {
        state.loginBusy = false;
        state.isOnline = true;
        state.offlineMode = false;
        if (action.payload?.effectiveNow) state.effectiveNow = action.payload.effectiveNow;
        if (action.payload?.state) applyServerPayload(state, action.payload.state);
        if (action.payload?.user) state.currentUser = action.payload.user;
      })
      .addCase(loginShopThunk.rejected, (state, action) => {
        state.loginBusy = false;
        state.loginError = action.payload || "Invalid Shop Name or Password.";
      })
      .addCase(logoutShopThunk.fulfilled, (state) => {
        state.currentUser = null;
        state.products = [];
        state.invoices = [];
        state.draftItems = [];
        state.brand = DEFAULT_BRAND;
        state.gstSettings = DEFAULT_GST;
        state.selectedInvoiceId = null;
        state.loginError = "";
        state.offlineMode = false;
        state.pendingSyncCount = 0;
      })
      .addCase(fetchStorefrontState.fulfilled, (state, action) => {
        state.isOnline = true;
        state.offlineMode = false;
        state.lastSyncedAt = Date.now();
        if (action.payload?.uiConfig?.remoteCommand?.nonce && state.lastCommandNonce === null) {
          state.lastCommandNonce = action.payload.uiConfig.remoteCommand.nonce;
        }
        applyServerPayload(state, action.payload, { preservePendingData: true });
      });
  }
});

export const {
  setActiveTab,
  setSelectedInvoiceId,
  setToast,
  clearToast,
  clearLoginError,
  setSyncState,
  applyServerState,
  sessionExpired,
  upsertProductLocal,
  removeProductLocal,
  adjustStockLocal,
  updatePriceLocal,
  bulkPriceLocal,
  setDraftItemsLocal,
  addInvoiceAndDeductStockLocal,
  updateInvoiceLocal,
  removeInvoiceLocal,
  setInvoiceStatusLocal,
  setBrandLocal,
  setGstLocal,
  applyBackupLocal
} = storefrontSlice.actions;

export default storefrontSlice.reducer;
