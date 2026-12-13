import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api } from "../utils/api";

const initialState = {
  authChecked: false,
  authenticated: false,
  storefrontUrl: null,
  adminLoginError: "",
  adminLoginBusy: false,
  shops: [],
  loginRequests: [],
  brandName: "Barkuva",
  persistentDb: true,
  connected: false,
  adminOnlineCount: 0,
  adminSessions: [],
  onlineShopSessions: [],
  oneTimeReveal: null,
  errorMsg: "",
  toast: ""
};

export const checkAdminSession = createAsyncThunk(
  "admin/checkSession",
  async (_, { rejectWithValue }) => {
    try {
      return await api.getAdminSession();
    } catch (err) {
      return rejectWithValue(err.message || "Could not connect to backend server");
    }
  }
);

export const adminLoginThunk = createAsyncThunk(
  "admin/login",
  async (password, { rejectWithValue }) => {
    try {
      return await api.adminLogin(password);
    } catch (err) {
      return rejectWithValue(err.message || "Invalid admin password.");
    }
  }
);

export const adminLogoutThunk = createAsyncThunk("admin/logout", async () => {
  try {
    await api.adminLogout();
  } catch {
  }
});

export const fetchAdminState = createAsyncThunk(
  "admin/fetchState",
  async (_, { rejectWithValue }) => {
    try {
      return await api.getState();
    } catch (err) {
      return rejectWithValue({ status: err.status, message: err.message });
    }
  }
);

export const createShopThunk = createAsyncThunk(
  "admin/createShop",
  async ({ shopName, password }, { rejectWithValue }) => {
    try {
      return await api.createShop(shopName, password);
    } catch (err) {
      return rejectWithValue(err.message || "Failed to create shop");
    }
  }
);

export const controlShopThunk = createAsyncThunk(
  "admin/controlShop",
  async ({ shopId, payload, notice }, { rejectWithValue }) => {
    try {
      const res = await api.controlShop(shopId, payload);
      return { res, notice };
    } catch (err) {
      return rejectWithValue(err.message || "Failed to update shop");
    }
  }
);

export const broadcastShopMessageThunk = createAsyncThunk(
  "admin/broadcastMessage",
  async (uiMessage, { rejectWithValue }) => {
    try {
      const res = await api.broadcastShopMessage(uiMessage);
      return { res, uiMessage };
    } catch (err) {
      return rejectWithValue(err.message || "Broadcast failed");
    }
  }
);

export const respondLoginRequestThunk = createAsyncThunk(
  "admin/respondLoginRequest",
  async ({ requestId, action, shopName = "" }, { rejectWithValue }) => {
    try {
      const res = await api.respondLoginRequest(requestId, action, shopName);
      return { res, action };
    } catch (err) {
      return rejectWithValue(err.message || "Failed to respond to login request");
    }
  }
);

export const deleteShopThunk = createAsyncThunk(
  "admin/deleteShop",
  async ({ shopId, shopName }, { rejectWithValue }) => {
    try {
      const res = await api.deleteShop(shopId);
      return { res, shopName };
    } catch (err) {
      return rejectWithValue(err.message || "Delete failed");
    }
  }
);

export const revokeAdminSessionThunk = createAsyncThunk(
  "admin/revokeSession",
  async ({ sessionId, keepSseId, label }, { rejectWithValue }) => {
    try {
      const res = await api.revokeAdminSession(sessionId, keepSseId);
      return { res, label };
    } catch (err) {
      return rejectWithValue(err.message || "Failed to remove session");
    }
  }
);

export const revokeOtherAdminSessionsThunk = createAsyncThunk(
  "admin/revokeOtherSessions",
  async (keepSseId, { rejectWithValue }) => {
    try {
      return await api.revokeOtherAdminSessions(keepSseId);
    } catch (err) {
      return rejectWithValue(err.message || "Failed to remove other sessions");
    }
  }
);

const adminSlice = createSlice({
  name: "admin",
  initialState,
  reducers: {
    setAdminConnected(state, action) {
      state.connected = Boolean(action.payload);
    },
    setAdminToast(state, action) {
      state.toast = action.payload;
    },
    clearAdminToast(state) {
      state.toast = "";
    },
    dismissOneTimeReveal(state) {
      state.oneTimeReveal = null;
    },
    forceAdminSessionEnded(state, action) {
      state.authenticated = false;
      state.connected = false;
      state.shops = [];
      state.loginRequests = [];
      state.adminOnlineCount = 0;
      state.adminSessions = [];
      state.onlineShopSessions = [];
      state.oneTimeReveal = null;
      state.adminLoginError =
        action.payload || "Your admin session was removed by another admin.";
    },
    applyAdminSseState(state, action) {
      const serverState = action.payload;
      if (!serverState) return;
      if (serverState.brand?.name) state.brandName = serverState.brand.name;
      if (typeof serverState.persistentDb === "boolean") {
        state.persistentDb = serverState.persistentDb;
      }
      if (Array.isArray(serverState.shops)) {
        state.shops = serverState.shops;
      }
      if (Array.isArray(serverState.loginRequests)) {
        state.loginRequests = serverState.loginRequests;
      }
      if (typeof serverState.adminOnlineCount === "number") {
        state.adminOnlineCount = serverState.adminOnlineCount;
      }
      if (Array.isArray(serverState.adminSessions)) {
        state.adminSessions = serverState.adminSessions;
      }
      if (Array.isArray(serverState.onlineShopSessions)) {
        state.onlineShopSessions = serverState.onlineShopSessions;
      }
    }
  },
  extraReducers: (builder) => {
    builder
      .addCase(checkAdminSession.fulfilled, (state, action) => {
        state.authChecked = true;
        state.authenticated = Boolean(action.payload?.authenticated);
        if (action.payload?.storefrontUrl) state.storefrontUrl = action.payload.storefrontUrl;
      })
      .addCase(checkAdminSession.rejected, (state, action) => {
        state.authChecked = true;
        state.errorMsg = action.payload || "Could not connect to backend server";
      })
      .addCase(adminLoginThunk.pending, (state) => {
        state.adminLoginBusy = true;
        state.adminLoginError = "";
      })
      .addCase(adminLoginThunk.fulfilled, (state, action) => {
        state.adminLoginBusy = false;
        state.authenticated = true;
        if (action.payload?.storefrontUrl) state.storefrontUrl = action.payload.storefrontUrl;
      })
      .addCase(adminLoginThunk.rejected, (state, action) => {
        state.adminLoginBusy = false;
        state.adminLoginError = action.payload || "Invalid admin password.";
      })
      .addCase(adminLogoutThunk.fulfilled, (state) => {
        state.authenticated = false;
        state.shops = [];
        state.loginRequests = [];
        state.adminOnlineCount = 0;
        state.adminSessions = [];
        state.onlineShopSessions = [];
        state.oneTimeReveal = null;
      })
      .addCase(fetchAdminState.fulfilled, (state, action) => {
        const data = action.payload;
        if (data?.brand?.name) state.brandName = data.brand.name;
        if (typeof data?.persistentDb === "boolean") state.persistentDb = data.persistentDb;
        if (Array.isArray(data?.shops)) state.shops = data.shops;
        if (Array.isArray(data?.loginRequests)) state.loginRequests = data.loginRequests;
        if (typeof data?.adminOnlineCount === "number") {
          state.adminOnlineCount = data.adminOnlineCount;
        }
        if (Array.isArray(data?.adminSessions)) {
          state.adminSessions = data.adminSessions;
        }
        if (Array.isArray(data?.onlineShopSessions)) {
          state.onlineShopSessions = data.onlineShopSessions;
        }
      })
      .addCase(fetchAdminState.rejected, (state, action) => {
        if (action.payload?.status === 401) {
          state.authenticated = false;
        } else {
          state.errorMsg = action.payload?.message || "Could not load backend data";
        }
      })
      .addCase(createShopThunk.fulfilled, (state, action) => {
        if (Array.isArray(action.payload?.shops)) state.shops = action.payload.shops;
        if (action.payload?.oneTimePassword) {
          state.oneTimeReveal = {
            shopName: action.payload.shop?.shopName || "",
            password: action.payload.oneTimePassword
          };
        }
        state.toast = `Created strong access for "${action.payload.shop?.shopName || "Shop"}"`;
      })
      .addCase(controlShopThunk.fulfilled, (state, action) => {
        const { res, notice } = action.payload;
        if (Array.isArray(res?.shops)) state.shops = res.shops;
        if (res?.oneTimePassword && res?.shop?.shopName) {
          state.oneTimeReveal = {
            shopName: res.shop.shopName,
            password: res.oneTimePassword
          };
        }
        if (notice) state.toast = notice;
      })
      .addCase(controlShopThunk.rejected, (state, action) => {
        state.toast = `Error: ${action.payload}`;
      })
      .addCase(broadcastShopMessageThunk.fulfilled, (state, action) => {
        const { res, uiMessage } = action.payload;
        if (Array.isArray(res?.shops)) state.shops = res.shops;
        state.toast = uiMessage ? "Message pushed to all shops" : "Cleared message for all shops";
      })
      .addCase(broadcastShopMessageThunk.rejected, (state, action) => {
        state.toast = `Error: ${action.payload}`;
      })
      .addCase(respondLoginRequestThunk.fulfilled, (state, action) => {
        const { res, action: decision } = action.payload;
        if (Array.isArray(res?.shops)) state.shops = res.shops;
        if (Array.isArray(res?.loginRequests)) state.loginRequests = res.loginRequests;
        state.toast =
          decision === "approve"
            ? `Allowed login for ${res?.shop?.email || res?.shop?.shopName || "user"}`
            : "Declined login request";
      })
      .addCase(respondLoginRequestThunk.rejected, (state, action) => {
        state.toast = `Error: ${action.payload}`;
      })
      .addCase(deleteShopThunk.fulfilled, (state, action) => {
        const { res, shopName } = action.payload;
        if (Array.isArray(res?.shops)) state.shops = res.shops;
        if (state.oneTimeReveal?.shopName === shopName) {
          state.oneTimeReveal = null;
        }
        state.toast = `Revoked access for ${shopName}`;
      })
      .addCase(deleteShopThunk.rejected, (state, action) => {
        state.toast = `Error: ${action.payload}`;
      })
      .addCase(revokeAdminSessionThunk.fulfilled, (state, action) => {
        const { res, label } = action.payload;
        if (typeof res?.adminOnlineCount === "number") {
          state.adminOnlineCount = res.adminOnlineCount;
        }
        if (Array.isArray(res?.adminSessions)) {
          state.adminSessions = res.adminSessions;
        }
        state.toast = `Permanently removed ${label || "backend session"}`;
      })
      .addCase(revokeAdminSessionThunk.rejected, (state, action) => {
        state.toast = `Error: ${action.payload}`;
      })
      .addCase(revokeOtherAdminSessionsThunk.fulfilled, (state, action) => {
        const res = action.payload;
        if (typeof res?.adminOnlineCount === "number") {
          state.adminOnlineCount = res.adminOnlineCount;
        }
        if (Array.isArray(res?.adminSessions)) {
          state.adminSessions = res.adminSessions;
        }
        state.toast = `Permanently removed ${res?.removedCount || 0} other backend session(s)`;
      })
      .addCase(revokeOtherAdminSessionsThunk.rejected, (state, action) => {
        state.toast = `Error: ${action.payload}`;
      });
  }
});

export const {
  setAdminConnected,
  setAdminToast,
  clearAdminToast,
  dismissOneTimeReveal,
  forceAdminSessionEnded,
  applyAdminSseState
} = adminSlice.actions;

export default adminSlice.reducer;
