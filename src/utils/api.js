const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

function apiUrl(path) {
  return `${API_BASE}${path}`;
}

async function request(url, options = {}) {
  const { timeoutMs = 15000, headers: extraHeaders, ...fetchOptions } = options;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0 ? window.setTimeout(() => controller.abort(), timeoutMs) : null;

  let res;
  try {
    res = await fetch(apiUrl(url), {
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(extraHeaders || {})
      },
      ...(controller ? { signal: controller.signal } : {}),
      ...fetchOptions
    });
  } catch {
    throw new Error("Server is waking up or unreachable. Please wait 30 seconds and try again.");
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
  if (!res.ok) {
    let message =
      res.status >= 502 && res.status <= 504
        ? "Server is waking up. Please wait 30 seconds and try again."
        : `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export const api = {
  getState: () => request("/api/state"),
  getHealth: () => request("/api/health"),

  // Admin Auth
  getAdminSession: () => request("/api/admin/session"),
  adminLogin: (password) =>
    request("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ password })
    }),
  adminLogout: () =>
    request("/api/admin/logout", {
      method: "POST"
    }),
  revokeAdminSession: (sessionId, keepSseId = "") =>
    request(`/api/admin/sessions/${encodeURIComponent(sessionId)}/revoke`, {
      method: "POST",
      body: JSON.stringify({ keepSseId })
    }),
  revokeOtherAdminSessions: (keepSseId = "") =>
    request("/api/admin/sessions/revoke-others", {
      method: "POST",
      body: JSON.stringify({ keepSseId })
    }),

  // Shop Auth (HttpOnly cookie session + Google OAuth Approval)
  getAuthConfig: () => request("/api/auth/config", { timeoutMs: 20000 }),
  getShopSession: (timeoutMs = 3500) => request("/api/auth/session", { timeoutMs }),
  loginShop: (shopName, password) =>
    request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ shopName, password })
    }),
  requestGoogleLogin: (credential, shopName) =>
    request("/api/auth/google-request", {
      method: "POST",
      body: JSON.stringify({ credential, shopName })
    }),
  requestEmailLogin: (email, shopName = "") =>
    request("/api/auth/email-request", {
      method: "POST",
      body: JSON.stringify({ email, shopName })
    }),
  getEmailLoginStatus: (requestId, token) =>
    request(
      `/api/auth/email-request/${encodeURIComponent(requestId)}/status?token=${encodeURIComponent(token)}`,
      { timeoutMs: 8000 }
    ),
  completeEmailLogin: (requestId, token) =>
    request(`/api/auth/email-request/${encodeURIComponent(requestId)}/complete`, {
      method: "POST",
      body: JSON.stringify({ token })
    }),
  cancelEmailLogin: (requestId, token) =>
    request(`/api/auth/email-request/${encodeURIComponent(requestId)}/cancel`, {
      method: "POST",
      body: JSON.stringify({ token })
    }),
  logoutShop: () =>
    request("/api/auth/logout", {
      method: "POST"
    }),

  // Admin Shop Management & Login Requests
  respondLoginRequest: (requestId, action, shopName = "") =>
    request(`/api/login-requests/${encodeURIComponent(requestId)}/respond`, {
      method: "POST",
      body: JSON.stringify({ action, shopName })
    }),
  getShops: () => request("/api/shops"),
  createShop: (shopName, password = "") =>
    request("/api/shops", {
      method: "POST",
      body: JSON.stringify({ shopName, password })
    }),
  controlShop: (shopId, payload) =>
    request(`/api/shops/${encodeURIComponent(shopId)}/control`, {
      method: "PATCH",
      body: JSON.stringify(payload)
    }),
  broadcastShopMessage: (uiMessage) =>
    request("/api/shops/broadcast", {
      method: "POST",
      body: JSON.stringify({ uiMessage })
    }),
  deleteShop: (shopId) =>
    request(`/api/shops/${encodeURIComponent(shopId)}`, {
      method: "DELETE"
    }),

  // Brand & GST
  updateBrand: (brand) =>
    request("/api/brand", {
      method: "PUT",
      body: JSON.stringify({ brand })
    }),
  updateGst: (gstSettings) =>
    request("/api/gst", {
      method: "PUT",
      body: JSON.stringify({ gstSettings })
    }),

  // Products
  createProduct: (product) =>
    request("/api/products", {
      method: "POST",
      body: JSON.stringify({ product })
    }),
  updateProduct: (id, product) =>
    request(`/api/products/${id}`, {
      method: "PUT",
      body: JSON.stringify({ product })
    }),
  adjustStock: (id, delta) =>
    request(`/api/products/${id}/stock`, {
      method: "PATCH",
      body: JSON.stringify({ delta })
    }),
  updatePrice: (id, cost, retail) =>
    request(`/api/products/${id}/price`, {
      method: "PATCH",
      body: JSON.stringify({ cost, retail })
    }),
  bulkPriceAdjust: (category, pctChange) =>
    request("/api/products/bulk-price", {
      method: "POST",
      body: JSON.stringify({ category, pctChange })
    }),
  deleteProduct: (id) =>
    request(`/api/products/${id}`, {
      method: "DELETE"
    }),

  // Draft & Invoices
  saveDraft: (items) =>
    request("/api/draft", {
      method: "PUT",
      body: JSON.stringify({ items })
    }),
  createInvoice: (payload) =>
    request("/api/invoices", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  updateInvoice: (id, payload) =>
    request(`/api/invoices/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(payload)
    }),
  toggleInvoiceStatus: (id, status) =>
    request(`/api/invoices/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status })
    }),
  deleteInvoice: (id) =>
    request(`/api/invoices/${encodeURIComponent(id)}`, {
      method: "DELETE"
    }),

  // Backup
  importBackup: (data) =>
    request("/api/backup/import", {
      method: "POST",
      body: JSON.stringify({ data })
    })
};

export function subscribeToStateEvents(onMessage, onStatusChange, { scope = "shop" } = {}) {
  let es = null;
  let retryTimer = null;
  let closed = false;

  const connect = () => {
    if (closed) return;
    try {
      const url = apiUrl(scope === "admin" ? "/api/events?scope=admin" : "/api/events");
      es = new EventSource(url, { withCredentials: true });
      es.onopen = () => {
        onStatusChange?.(true);
      };
      es.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data);
          if (
            parsed?.type === "admin_session_revoked" ||
            parsed?.type === "admin_tab_closed" ||
            parsed?.type === "session_revoked"
          ) {
            closed = true;
            if (retryTimer) window.clearTimeout(retryTimer);
            es?.close();
          }
          onMessage?.(parsed);
        } catch {
        }
      };
      es.onerror = () => {
        onStatusChange?.(false);
        es?.close();
        if (!closed) {
          retryTimer = window.setTimeout(connect, 2500);
        }
      };
    } catch {
      onStatusChange?.(false);
    }
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) window.clearTimeout(retryTimer);
    es?.close();
  };
}
