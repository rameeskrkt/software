import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api } from "../utils/api";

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
      "Manage SKUs, studio costs, retail pricing, and stock levels across your collections.",
    primaryActionLabel: ""
  },
  remoteCommand: null
};

const initialState = {
  authChecked: false,
  currentUser: null,
  loginError: "",
  loginBusy: false,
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

function handleApiFailure(err, dispatch) {
  if (err?.status === 401) {
    dispatch(sessionExpired("Session expired. Please sign in again."));
  } else if (err?.message) {
    dispatch(setToast(err.message));
  }
}

export const checkShopSession = createAsyncThunk("storefront/checkShopSession", async () => {
  return api.getShopSession();
});

export const loginShopThunk = createAsyncThunk(
  "storefront/loginShop",
  async ({ shopName, password }, { rejectWithValue }) => {
    try {
      return await api.loginShop(shopName, password);
    } catch (err) {
      return rejectWithValue(err.message || "Invalid Shop Name or Password.");
    }
  }
);

export const logoutShopThunk = createAsyncThunk("storefront/logoutShop", async () => {
  try {
    await api.logoutShop();
  } catch {
  }
});

export const fetchStorefrontState = createAsyncThunk(
  "storefront/fetchState",
  async (_, { dispatch, rejectWithValue }) => {
    try {
      return await api.getState();
    } catch (err) {
      if (err?.status === 401) {
        dispatch(sessionExpired("Session expired. Please sign in again."));
      }
      return rejectWithValue(err.message || "Failed to load state");
    }
  }
);

export const saveProductThunk = createAsyncThunk(
  "storefront/saveProduct",
  async ({ entry, existingId }, { dispatch }) => {
    if (existingId === null) {
      const newProduct = { ...entry, id: Date.now() };
      dispatch(upsertProductLocal({ product: newProduct, isNew: true }));
      dispatch(setToast(`Added "${entry.name}" to catalog`));
      api.createProduct(newProduct).catch((err) => handleApiFailure(err, dispatch));
    } else {
      const updated = { ...entry, id: existingId };
      dispatch(upsertProductLocal({ product: updated, isNew: false }));
      dispatch(setToast(`Saved "${entry.name}"`));
      api.updateProduct(existingId, entry).catch((err) => handleApiFailure(err, dispatch));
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
    api.deleteProduct(id).catch((err) => handleApiFailure(err, dispatch));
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
    api.adjustStock(productId, delta).catch((err) => handleApiFailure(err, dispatch));
  }
);

export const updatePriceThunk = createAsyncThunk(
  "storefront/updatePrice",
  async ({ productId, cost, retail }, { dispatch }) => {
    dispatch(updatePriceLocal({ productId, cost, retail }));
    api.updatePrice(productId, cost, retail).catch((err) => handleApiFailure(err, dispatch));
  }
);

export const bulkPriceAdjustThunk = createAsyncThunk(
  "storefront/bulkPriceAdjust",
  async ({ category, pctChange }, { dispatch }) => {
    dispatch(bulkPriceLocal({ category, pctChange }));
    const scopeLabel = category === "All" ? "all collections" : category;
    dispatch(
      setToast(
        `Applied ${pctChange > 0 ? `+${pctChange}` : pctChange}% retail adjustment to ${scopeLabel}`
      )
    );
    api.bulkPriceAdjust(category, pctChange).catch((err) => handleApiFailure(err, dispatch));
  }
);

export const saveDraftThunk = createAsyncThunk(
  "storefront/saveDraft",
  async (nextOrUpdater, { dispatch, getState }) => {
    const prev = getState().storefront.draftItems;
    const next = typeof nextOrUpdater === "function" ? nextOrUpdater(prev) : nextOrUpdater;
    dispatch(setDraftItemsLocal(next));
    api.saveDraft(next).catch((err) => handleApiFailure(err, dispatch));
  }
);

export const generateInvoiceThunk = createAsyncThunk(
  "storefront/generateInvoice",
  async ({ customer, phone, discountPct = 0, paymentMethod = "Cash" }, { dispatch, getState }) => {
    const { invoices, draftItems } = getState().storefront;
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

    dispatch(addInvoiceAndDeductStockLocal(newInvoice));
    dispatch(setToast(`Generated ${newId} for ${customer}`));

    api
      .createInvoice({ customer, phone, discountPct, paymentMethod, items: draftItems })
      .then((res) => {
        if (res?.invoice?.id) dispatch(setSelectedInvoiceId(res.invoice.id));
      })
      .catch((err) => handleApiFailure(err, dispatch));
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
    api
      .updateInvoice(invoiceId, { customer, phone, discountPct, paymentMethod, items: draftItems })
      .catch((err) => handleApiFailure(err, dispatch));
  }
);

export const deleteInvoiceThunk = createAsyncThunk(
  "storefront/deleteInvoice",
  async (invoiceId, { dispatch }) => {
    dispatch(removeInvoiceLocal(invoiceId));
    dispatch(setToast(`Deleted ${invoiceId}`));
    api.deleteInvoice(invoiceId).catch((err) => handleApiFailure(err, dispatch));
  }
);

export const toggleInvoiceStatusThunk = createAsyncThunk(
  "storefront/toggleInvoiceStatus",
  async (invoiceId, { dispatch, getState }) => {
    const inv = getState().storefront.invoices.find((i) => i.id === invoiceId);
    const nextStatus = inv?.status === "Paid" ? "Pending" : "Paid";
    dispatch(setInvoiceStatusLocal({ invoiceId, status: nextStatus }));
    dispatch(setToast(`${invoiceId} marked as ${nextStatus}`));
    api.toggleInvoiceStatus(invoiceId, nextStatus).catch((err) => handleApiFailure(err, dispatch));
  }
);

export const updateBrandThunk = createAsyncThunk(
  "storefront/updateBrand",
  async (nextBrand, { dispatch }) => {
    dispatch(setBrandLocal(nextBrand));
    dispatch(setToast(`Updated brand to "${nextBrand.name}"`));
    api.updateBrand(nextBrand).catch((err) => handleApiFailure(err, dispatch));
  }
);

export const updateGstThunk = createAsyncThunk(
  "storefront/updateGst",
  async (nextGst, { dispatch }) => {
    dispatch(setGstLocal(nextGst));
    dispatch(setToast("Updated GST settings"));
    api.updateGst(nextGst).catch((err) => handleApiFailure(err, dispatch));
  }
);

export const importBackupThunk = createAsyncThunk(
  "storefront/importBackup",
  async (data, { dispatch }) => {
    dispatch(applyBackupLocal(data));
    dispatch(setToast("Restored data from backup"));
    api.importBackup(data).catch((err) => handleApiFailure(err, dispatch));
  }
);

function applyServerPayload(state, serverState) {
  if (!serverState) return;
  if (serverState.myShop) state.currentUser = serverState.myShop;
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
    applyServerState(state, action) {
      applyServerPayload(state, action.payload);
    },
    sessionExpired(state, action) {
      state.currentUser = null;
      state.products = [];
      state.invoices = [];
      state.draftItems = [];
      state.selectedInvoiceId = null;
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
      .addCase(checkShopSession.fulfilled, (state, action) => {
        state.authChecked = true;
        if (action.payload?.authenticated && action.payload?.user) {
          state.currentUser = action.payload.user;
        }
      })
      .addCase(checkShopSession.rejected, (state) => {
        state.authChecked = true;
      })
      .addCase(loginShopThunk.pending, (state) => {
        state.loginBusy = true;
        state.loginError = "";
      })
      .addCase(loginShopThunk.fulfilled, (state, action) => {
        state.loginBusy = false;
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
        state.selectedInvoiceId = null;
        state.loginError = "";
      })
      .addCase(fetchStorefrontState.fulfilled, (state, action) => {
        if (action.payload?.uiConfig?.remoteCommand?.nonce && state.lastCommandNonce === null) {
          state.lastCommandNonce = action.payload.uiConfig.remoteCommand.nonce;
        }
        applyServerPayload(state, action.payload);
      });
  }
});

export const {
  setActiveTab,
  setSelectedInvoiceId,
  setToast,
  clearToast,
  clearLoginError,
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
