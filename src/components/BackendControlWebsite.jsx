import { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  adminLoginThunk,
  adminLogoutThunk,
  applyAdminSseState,
  broadcastShopMessageThunk,
  checkAdminSession,
  clearAdminToast,
  controlShopThunk,
  createShopThunk,
  deleteShopThunk,
  dismissOneTimeReveal,
  fetchAdminState,
  respondLoginRequestThunk,
  setAdminConnected,
  setAdminToast
} from "../store/adminSlice";
import { subscribeToStateEvents } from "../utils/api";
import { applyUiTheme } from "../utils/theme";

function formatDateTime(iso) {
  if (!iso) return "Never";
  try {
    return new Date(iso).toLocaleString([], {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
  } catch {
    return iso;
  }
}

function toLocalDateTimeInputValue(iso) {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function validateStrongPassword(pw, shopName = "") {
  const str = String(pw || "");
  if (str.length < 12) return "Password must be at least 12 characters long.";
  if (/\s/.test(str)) return "Password cannot contain spaces.";
  if (!/[A-Z]/.test(str)) return "Password must include at least 1 uppercase letter.";
  if (!/[a-z]/.test(str)) return "Password must include at least 1 lowercase letter.";
  if (!/[0-9]/.test(str)) return "Password must include at least 1 number.";
  if (!/[^A-Za-z0-9]/.test(str)) {
    return "Password must include at least 1 special symbol (e.g. !@#$%).";
  }
  const lower = str.toLowerCase();
  const cleanShop = String(shopName || "").trim().toLowerCase();
  if (cleanShop.length >= 3 && lower.includes(cleanShop)) {
    return "Password cannot contain the shop name.";
  }
  if (/^(password|admin|qwerty|123456)/i.test(lower) || /(.)\1{3,}/.test(str)) {
    return "Password is too predictable. Avoid common words or repeated characters.";
  }
  return null;
}

export function BackendControlWebsite({ onNavigateStorefront }) {
  const dispatch = useDispatch();
  const {
    authChecked,
    authenticated,
    storefrontUrl,
    adminLoginError,
    adminLoginBusy,
    shops,
    loginRequests,
    brandName,
    persistentDb,
    connected,
    oneTimeReveal,
    errorMsg,
    toast
  } = useSelector((s) => s.admin);

  // Local UI/form state (kept outside Redux)
  const [adminPasswordInput, setAdminPasswordInput] = useState("");
  const [showAdminPw, setShowAdminPw] = useState(false);
  const [newShopName, setNewShopName] = useState("");
  const [customPassword, setCustomPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [revealedIds, setRevealedIds] = useState({});
  const [messageDrafts, setMessageDrafts] = useState({});
  const [scheduleDrafts, setScheduleDrafts] = useState({});
  const [broadcastInput, setBroadcastInput] = useState("");
  const [filter, setFilter] = useState("all");
  const [requestShopNames, setRequestShopNames] = useState({});
  const [respondingId, setRespondingId] = useState(null);

  const toastTimerRef = useRef(null);

  useEffect(() => {
    if (!toast) return;
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      dispatch(clearAdminToast());
    }, 2600);
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [toast, dispatch]);

  useEffect(() => {
    applyUiTheme({ surfacePreset: "warm", primaryColor: "#972B16", borderRadius: "balanced" });
    document.title = `${brandName} — Backend Control`;
    const link = document.getElementById("app-favicon");
    if (link) link.setAttribute("href", "/favicon-admin.svg");
  }, [brandName]);

  useEffect(() => {
    dispatch(checkAdminSession());
  }, [dispatch]);

  useEffect(() => {
    if (!authenticated) return;
    dispatch(fetchAdminState());

    const unsub = subscribeToStateEvents(
      (msg) => {
        if (msg?.state) dispatch(applyAdminSseState(msg.state));
      },
      (isUp) => {
        dispatch(setAdminConnected(isUp));
      },
      { scope: "admin" }
    );

    return () => {
      unsub();
    };
  }, [authenticated, dispatch]);

  // Seed message & schedule draft inputs for new shops without overwriting unsaved edits
  useEffect(() => {
    setMessageDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of shops) {
        if (next[s.id] === undefined) {
          next[s.id] = s.uiMessage || "";
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setScheduleDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const s of shops) {
        if (next[s.id] === undefined) {
          next[s.id] = toLocalDateTimeInputValue(s.paymentBlockAt);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [shops]);

  const pendingRequests = useMemo(
    () => (loginRequests || []).filter((r) => r.status === "pending"),
    [loginRequests]
  );

  const stats = useMemo(() => {
    const total = shops.length;
    const online = shops.filter((s) => s.online).length;
    const blocked = shops.filter((s) => s.blocked).length;
    return { total, online, blocked };
  }, [shops]);

  const filteredShops = useMemo(() => {
    if (filter === "online") return shops.filter((s) => s.online);
    if (filter === "blocked") return shops.filter((s) => s.blocked);
    return shops;
  }, [shops, filter]);

  const handleAdminLogin = async (e) => {
    e.preventDefault();
    if (!adminPasswordInput) return;
    const res = await dispatch(adminLoginThunk(adminPasswordInput));
    if (adminLoginThunk.fulfilled.match(res)) {
      setAdminPasswordInput("");
      setShowAdminPw(false);
    }
  };

  const handleCreateShop = async (e) => {
    e.preventDefault();
    const shopName = newShopName.trim();
    const password = customPassword.trim();
    if (!shopName) {
      setCreateError("Please enter a shop name.");
      return;
    }
    if (password) {
      const pwErr = validateStrongPassword(password, shopName);
      if (pwErr) {
        setCreateError(pwErr);
        return;
      }
    }
    setCreating(true);
    setCreateError("");
    const res = await dispatch(createShopThunk({ shopName, password }));
    setCreating(false);
    if (createShopThunk.fulfilled.match(res)) {
      setNewShopName("");
      setCustomPassword("");
    } else {
      setCreateError(res.payload || "Failed to create shop");
    }
  };

  const handleCopyCredentials = async (shopName, password) => {
    const text = `Shop Name: ${shopName}\nPassword: ${password}`;
    try {
      await navigator.clipboard.writeText(text);
      dispatch(setAdminToast(`Copied credentials for ${shopName}`));
    } catch {
      dispatch(setAdminToast("Copy failed — select and copy manually"));
    }
  };

  const handleSaveShopMessage = (shop) => {
    const msg = (messageDrafts[shop.id] ?? "").trim();
    dispatch(
      controlShopThunk({
        shopId: shop.id,
        payload: { uiMessage: msg },
        notice: msg ? `Message sent to ${shop.shopName}'s UI` : `Cleared message for ${shop.shopName}`
      })
    );
  };

  const handleClearShopMessage = (shop) => {
    setMessageDrafts((prev) => ({ ...prev, [shop.id]: "" }));
    dispatch(
      controlShopThunk({
        shopId: shop.id,
        payload: { uiMessage: "" },
        notice: `Cleared message for ${shop.shopName}`
      })
    );
  };

  const handleToggleBlock = (shop) => {
    const nextBlocked = !shop.blocked;
    const elapsedSchedule =
      !nextBlocked && shop.paymentBlockAt && Date.parse(shop.paymentBlockAt) <= Date.now();
    if (elapsedSchedule) {
      setScheduleDrafts((prev) => ({ ...prev, [shop.id]: "" }));
    }
    dispatch(
      controlShopThunk({
        shopId: shop.id,
        payload: {
          blocked: nextBlocked,
          ...(elapsedSchedule ? { paymentBlockAt: "" } : {}),
          blockedReason: nextBlocked
            ? (
                messageDrafts[shop.id] ||
                shop.uiMessage ||
                "Pay ₹499 to keep your connection active."
              ).trim()
            : ""
        },
        notice: nextBlocked ? `Blocked UI for ${shop.shopName}` : `Unblocked UI for ${shop.shopName}`
      })
    );
  };

  const applyPaymentSchedule = (shop, isoOrEmpty, draftVal) => {
    setScheduleDrafts((prev) => ({ ...prev, [shop.id]: draftVal }));
    dispatch(
      controlShopThunk({
        shopId: shop.id,
        payload: { paymentBlockAt: isoOrEmpty },
        notice: isoOrEmpty
          ? `Scheduled ₹499 payment block for ${shop.shopName} (${formatDateTime(isoOrEmpty)})`
          : `Cleared scheduled payment block for ${shop.shopName}`
      })
    );
  };

  const handleSaveBlockSchedule = (shop) => {
    const raw = (scheduleDrafts[shop.id] ?? "").trim();
    if (!raw) {
      applyPaymentSchedule(shop, "", "");
      return;
    }
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) {
      dispatch(setAdminToast("Please pick a valid date & time"));
      return;
    }
    applyPaymentSchedule(shop, parsed.toISOString(), raw);
  };

  const handleQuickScheduleOffset = (shop, days) => {
    const targetIso = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    applyPaymentSchedule(shop, targetIso, toLocalDateTimeInputValue(targetIso));
  };

  const handleBroadcastAll = async (e) => {
    e.preventDefault();
    const msg = broadcastInput.trim();
    const res = await dispatch(broadcastShopMessageThunk(msg));
    if (broadcastShopMessageThunk.fulfilled.match(res)) {
      const syncedDrafts = {};
      for (const s of res.payload?.res?.shops || []) syncedDrafts[s.id] = msg;
      setMessageDrafts(syncedDrafts);
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-light-primary border-t-transparent rounded-full animate-spin" />
          <p className="font-body text-body-md text-light-on-surface-variant">
            Checking Backend Session...
          </p>
        </div>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-md bg-light-surface-container-lowest border border-light-error/40 p-6 space-y-4 shadow-sm">
          <h1 className="font-headline text-title-lg text-light-error">
            Backend Server Unreachable
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant">{errorMsg}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded bg-light-primary hover:bg-light-primary-container text-light-on-primary font-label text-label-md cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  // Admin Login Gate
  if (!authenticated) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm p-7 space-y-6">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded bg-light-primary text-light-on-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                shield_lock
              </span>
            </span>
            <div>
              <h1 className="font-headline text-title-lg text-light-on-surface">
                {brandName} Backend Login
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Protected admin panel — enter your Admin Password
              </p>
            </div>
          </div>

          <form onSubmit={handleAdminLogin} className="space-y-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">Admin Password</span>
              <div className="relative">
                <input
                  type={showAdminPw ? "text" : "password"}
                  required
                  autoFocus
                  value={adminPasswordInput}
                  onChange={(e) => setAdminPasswordInput(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full px-3 py-2.5 pr-10 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-mono text-mono-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPw((v) => !v)}
                  aria-label={showAdminPw ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-light-on-surface-variant hover:text-light-on-surface cursor-pointer flex items-center"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {showAdminPw ? "visibility_off" : "visibility"}
                  </span>
                </button>
              </div>
            </label>

            {adminLoginError && (
              <div className="p-3 rounded bg-light-error-container text-on-error-container text-body-sm">
                {adminLoginError}
              </div>
            )}

            <button
              type="submit"
              disabled={adminLoginBusy}
              className="w-full py-2.5 px-4 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {adminLoginBusy ? "Verifying..." : "Unlock Backend"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface flex flex-col font-body">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-light-surface-container-lowest border-b border-light-outline-variant">
        <div className="max-w-7xl mx-auto px-page-margin h-16 flex items-center justify-between gap-gutter-lg">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                shield_lock
              </span>
            </span>
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-headline text-title-lg text-light-on-surface truncate">
                {brandName} Backend
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-label text-label-sm ${
                  connected
                    ? "bg-success-container text-on-success-container"
                    : "bg-light-error-container text-on-error-container"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    connected ? "bg-success animate-pulse" : "bg-light-error"
                  }`}
                />
                {connected ? "Live" : "Reconnecting"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={storefrontUrl || "/"}
              target={storefrontUrl ? "_blank" : undefined}
              rel={storefrontUrl ? "noopener noreferrer" : undefined}
              onClick={(e) => {
                if (!storefrontUrl && onNavigateStorefront) {
                  e.preventDefault();
                  onNavigateStorefront();
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                open_in_new
              </span>
              <span className="hidden sm:inline">Open Storefront</span>
            </a>

            <button
              type="button"
              onClick={() => dispatch(adminLogoutThunk())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-error-container/40 text-light-on-surface hover:text-light-error font-label text-label-md transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                logout
              </span>
              <span>Lock</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-page-margin py-gutter-xl pb-24 flex flex-col gap-gutter-lg">
        {/* Heading */}
        <section className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Shop Access &amp; UI Control
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Passwords are encrypted with salted <code className="font-mono text-mono-sm">scrypt</code> hashes and protected by brute-force lockout &amp; signed <code className="font-mono text-mono-sm">HttpOnly</code> sessions.
          </p>
        </section>

        {!persistentDb && (
          <div className="p-3.5 rounded-md bg-warning-container border border-warning/30 text-on-warning-container text-body-sm flex items-start gap-2.5">
            <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">warning</span>
            <div>
              <strong>Temporary File Storage Active:</strong> Set <code className="font-mono">DATABASE_URL</code> (PostgreSQL) in your server environment so generated shops &amp; passwords never reset when the server sleeps or redeploys.
            </div>
          </div>
        )}

        {/* Incoming Email Login Requests (Live Approval Queue) */}
        <section
          aria-label="Email login requests"
          className={`rounded-md border p-5 space-y-3 shadow-sm transition-colors ${
            pendingRequests.length > 0
              ? "bg-light-surface-container-lowest border-light-primary ring-1 ring-light-primary/20"
              : "bg-light-surface-container-lowest border-light-outline-variant"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`material-symbols-outlined text-[20px] ${
                  pendingRequests.length > 0 ? "text-light-primary" : "text-light-on-surface-variant"
                }`}
                aria-hidden="true"
              >
                mark_email_unread
              </span>
              <h2 className="font-headline text-title-md text-light-on-surface">
                Email Login Requests
              </h2>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-label text-label-sm ${
                pendingRequests.length > 0
                  ? "bg-light-primary text-light-on-primary"
                  : "bg-light-surface-container-low text-light-on-surface-variant border border-light-outline-variant"
              }`}
            >
              {pendingRequests.length > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
              )}
              <span>
                {pendingRequests.length > 0
                  ? `${pendingRequests.length} Pending Approval`
                  : "No Pending Requests"}
              </span>
            </span>
          </div>

          {pendingRequests.length === 0 ? (
            <p className="font-body text-body-sm text-light-on-surface-variant">
              When a user tries to sign in with their email on the login screen, an approval request showing their email will appear here automatically.
            </p>
          ) : (
            <div className="space-y-2.5">
              {pendingRequests.map((reqItem) => {
                const shopDraft =
                  requestShopNames[reqItem.id] !== undefined
                    ? requestShopNames[reqItem.id]
                    : reqItem.shopName || "";
                const busy = respondingId === reqItem.id;
                return (
                  <div
                    key={reqItem.id}
                    className="p-4 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {reqItem.googlePicture && (
                          <img
                            src={reqItem.googlePicture}
                            alt={reqItem.googleName || reqItem.email}
                            className="w-6 h-6 rounded-full border border-light-outline-variant object-cover"
                          />
                        )}
                        <span className="inline-flex items-center gap-1.5 font-headline text-title-md text-light-on-surface">
                          <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
                            mail
                          </span>
                          <span>{reqItem.email}</span>
                        </span>
                        {reqItem.googleVerified && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                            <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                              verified
                            </span>
                            <span>Google Verified</span>
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm">
                          Allow login?
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant">
                          {reqItem.existingShop ? "Existing Shop" : "New Shop"}
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant">
                        {reqItem.googleName ? `${reqItem.googleName} · ` : ""}Requested at {formatDateTime(reqItem.createdAt)} · Shop Name:{" "}
                        <strong className="text-light-on-surface">{reqItem.shopName}</strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <input
                        type="text"
                        value={shopDraft}
                        onChange={(e) =>
                          setRequestShopNames((prev) => ({
                            ...prev,
                            [reqItem.id]: e.target.value
                          }))
                        }
                        placeholder="Shop name"
                        aria-label={`Shop name for ${reqItem.email}`}
                        className="w-44 px-3 py-1.5 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-sm focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setRespondingId(reqItem.id);
                          await dispatch(
                            respondLoginRequestThunk({
                              requestId: reqItem.id,
                              action: "approve",
                              shopName: shopDraft.trim()
                            })
                          );
                          setRespondingId(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-success hover:bg-success/90 text-on-success font-label text-label-md transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          check_circle
                        </span>
                        <span>Allow</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setRespondingId(reqItem.id);
                          await dispatch(
                            respondLoginRequestThunk({
                              requestId: reqItem.id,
                              action: "decline"
                            })
                          );
                          setRespondingId(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-error-container/40 text-light-on-surface hover:text-light-error font-label text-label-md transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          close
                        </span>
                        <span>Decline</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Generate Shop & Strong Password Card */}
        <form
          onSubmit={handleCreateShop}
          className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-light-primary" aria-hidden="true">
              add_business
            </span>
            <h2 className="font-headline text-title-md text-light-on-surface">
              Generate Shop Name &amp; Strong Password
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <label className="sm:col-span-5 flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">Shop Name</span>
              <input
                type="text"
                required
                value={newShopName}
                onChange={(e) => setNewShopName(e.target.value)}
                placeholder="e.g. Malabar Ceramics"
                className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </label>

            <label className="sm:col-span-4 flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">
                Custom Password <span className="text-light-on-surface-variant font-normal">(optional)</span>
              </span>
              <input
                type="text"
                value={customPassword}
                onChange={(e) => setCustomPassword(e.target.value)}
                placeholder="Blank = 16-char strong password"
                className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-mono text-mono-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </label>

            <button
              type="submit"
              disabled={creating}
              className="sm:col-span-3 px-4 py-2 rounded bg-light-primary hover:bg-light-primary-container text-light-on-primary font-label text-label-md transition-colors cursor-pointer disabled:opacity-60 h-[42px]"
            >
              {creating ? "Generating..." : "Generate Access"}
            </button>
          </div>

          {createError && (
            <div className="p-3 rounded bg-light-error-container text-on-error-container text-body-sm">
              {createError}
            </div>
          )}

          {oneTimeReveal && (
            <div className="p-4 rounded bg-success-container/60 border border-success/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="font-label text-label-md text-on-success-container flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[18px]">verified_user</span>
                  <span>Generated Credentials for {oneTimeReveal.shopName}</span>
                </div>
                <div className="font-mono text-mono-md text-light-on-surface">
                  Password: <span className="font-bold select-all">{oneTimeReveal.password}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopyCredentials(oneTimeReveal.shopName, oneTimeReveal.password)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-success text-on-success font-label text-label-md cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">content_copy</span>
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={() => dispatch(dismissOneTimeReveal())}
                  className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-label text-label-md cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
        </form>

        {/* Summary KPI Strip */}
        <section aria-label="Shop summary" className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`p-5 rounded-md border text-left flex flex-col gap-1 transition-all cursor-pointer ${
              filter === "all"
                ? "bg-light-surface-container-lowest border-light-primary ring-1 ring-light-primary/20 shadow-sm"
                : "bg-light-surface-container-lowest border-light-outline-variant hover:bg-light-surface-container-low"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-light-on-surface-variant">
                Authorized Shops
              </span>
              <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
                storefront
              </span>
            </div>
            <div className="font-headline text-headline-lg text-light-on-surface tabular-nums mt-1">
              {stats.total}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFilter("online")}
            className={`p-5 rounded-md border text-left flex flex-col gap-1 transition-all cursor-pointer ${
              filter === "online"
                ? "bg-light-surface-container-lowest border-success ring-1 ring-success/20 shadow-sm"
                : "bg-light-surface-container-lowest border-light-outline-variant hover:bg-light-surface-container-low"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-light-on-surface-variant">
                Online Now
              </span>
              <span className="material-symbols-outlined text-[18px] text-success" aria-hidden="true">
                wifi
              </span>
            </div>
            <div className="font-headline text-headline-lg text-success tabular-nums mt-1">
              {stats.online}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFilter("blocked")}
            className={`p-5 rounded-md border text-left flex flex-col gap-1 transition-all cursor-pointer ${
              filter === "blocked"
                ? "bg-light-surface-container-lowest border-light-error ring-1 ring-light-error/20 shadow-sm"
                : "bg-light-surface-container-lowest border-light-outline-variant hover:bg-light-surface-container-low"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-light-on-surface-variant">
                Blocked UI
              </span>
              <span className="material-symbols-outlined text-[18px] text-light-error" aria-hidden="true">
                block
              </span>
            </div>
            <div className="font-headline text-headline-lg text-light-error tabular-nums mt-1">
              {stats.blocked}
            </div>
          </button>
        </section>

        {/* Broadcast Message Bar */}
        {shops.length > 0 && (
          <form
            onSubmit={handleBroadcastAll}
            className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
          >
            <div className="flex items-center gap-2 font-label text-label-md text-light-on-surface shrink-0">
              <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
                campaign
              </span>
              <span>All Shops UI Message</span>
            </div>
            <input
              type="text"
              value={broadcastInput}
              onChange={(e) => setBroadcastInput(e.target.value)}
              placeholder="Send a message to every shop's UI..."
              className="flex-1 px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
            />
            <div className="flex gap-2 shrink-0">
              <button
                type="submit"
                className="px-4 py-2 rounded bg-light-primary hover:bg-light-primary-container text-light-on-primary font-label text-label-md transition-colors cursor-pointer"
              >
                Send to All
              </button>
              <button
                type="button"
                onClick={async () => {
                  setBroadcastInput("");
                  const res = await dispatch(broadcastShopMessageThunk(""));
                  if (broadcastShopMessageThunk.fulfilled.match(res)) {
                    setMessageDrafts({});
                  }
                }}
                className="px-3.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
              >
                Clear All
              </button>
            </div>
          </form>
        )}

        {/* Shops List */}
        {filteredShops.length === 0 ? (
          <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-12 text-center space-y-2">
            <span className="material-symbols-outlined text-[36px] text-light-on-surface-variant">
              storefront
            </span>
            <h2 className="font-headline text-title-md text-light-on-surface">
              {shops.length === 0 ? "No shops generated yet" : "No shops match this filter"}
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant max-w-md mx-auto">
              Use the form above to generate a Shop Name and strong password. Only generated credentials can sign in on the frontend.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredShops.map((shop) => {
              const draft = messageDrafts[shop.id] ?? "";
              return (
                <article
                  key={shop.id}
                  className={`rounded-md border p-5 space-y-3.5 transition-colors ${
                    shop.blocked
                      ? "bg-light-error-container/25 border-light-error/40"
                      : "bg-light-surface-container-lowest border-light-outline-variant"
                  }`}
                >
                  {/* Top Row: Shop Name + Security Badges + Block/Delete */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-center text-light-primary shrink-0">
                        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                          storefront
                        </span>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-headline text-title-md text-light-on-surface truncate">
                            {shop.shopName}
                          </h3>
                          {shop.email && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-light-surface-container-low border border-light-outline-variant font-mono text-mono-sm text-light-on-surface-variant">
                              <span className="material-symbols-outlined text-[13px] text-light-primary" aria-hidden="true">
                                mail
                              </span>
                              <span>{shop.email}</span>
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-label text-label-sm ${
                              shop.online
                                ? "bg-success-container text-on-success-container"
                                : "bg-light-surface-container-low text-light-on-surface-variant border border-light-outline-variant"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                shop.online ? "bg-success" : "bg-light-outline"
                              }`}
                            />
                            {shop.online ? "Online" : "Offline"}
                          </span>
                          {shop.blocked && (
                            <span className="px-2.5 py-0.5 rounded-full font-label text-label-sm bg-light-error-container text-on-error-container">
                              UI Blocked
                            </span>
                          )}
                          {shop.paymentBlockAt && !shop.blocked && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-label text-label-sm bg-warning-container text-on-warning-container">
                              <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                                schedule
                              </span>
                              <span>Block due: {formatDateTime(shop.paymentBlockAt)}</span>
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-body-sm text-light-on-surface-variant">
                          {shop.password ? (
                            <>
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant font-mono text-mono-sm text-light-on-surface">
                                <span>
                                  PW: {revealedIds[shop.id] ? shop.password : "••••••••••••••••"}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedIds((prev) => ({
                                      ...prev,
                                      [shop.id]: !prev[shop.id]
                                    }))
                                  }
                                  title={revealedIds[shop.id] ? "Hide password" : "Show password"}
                                  className="text-light-on-surface-variant hover:text-light-primary cursor-pointer flex items-center"
                                >
                                  <span className="material-symbols-outlined text-[15px]">
                                    {revealedIds[shop.id] ? "visibility_off" : "visibility"}
                                  </span>
                                </button>
                              </span>

                              <button
                                type="button"
                                onClick={() => handleCopyCredentials(shop.shopName, shop.password)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-light-outline-variant hover:bg-light-surface-container-low text-light-on-surface font-label text-label-sm cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[14px]">
                                  content_copy
                                </span>
                                <span>Copy</span>
                              </button>
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface">
                              <span className="material-symbols-outlined text-[14px] text-success">
                                enhanced_encryption
                              </span>
                              <span>scrypt-32k (v{shop.passwordVersion || 1})</span>
                            </span>
                          )}

                          {shop.failedLoginCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-warning-container text-on-warning-container font-label text-label-sm">
                              <span className="material-symbols-outlined text-[14px]">warning</span>
                              <span>
                                {shop.failedLoginCount} failed login attempt
                                {shop.failedLoginCount === 1 ? "" : "s"}
                              </span>
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              dispatch(
                                controlShopThunk({
                                  shopId: shop.id,
                                  payload: { regeneratePassword: true },
                                  notice: `Generated new strong password for ${shop.shopName}`
                                })
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-light-outline-variant hover:bg-light-surface-container-low text-light-on-surface font-label text-label-sm cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[14px]">refresh</span>
                            <span>New Password</span>
                          </button>

                          <span>
                            · Last login: {formatDateTime(shop.lastLoginAt)} ({shop.loginCount || 0}x)
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleBlock(shop)}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 rounded font-label text-label-md transition-colors cursor-pointer ${
                          shop.blocked
                            ? "bg-success hover:bg-success/90 text-on-success"
                            : "bg-light-error hover:bg-light-error/90 text-light-on-error"
                        }`}
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          {shop.blocked ? "lock_open" : "block"}
                        </span>
                        <span>{shop.blocked ? "Unblock UI" : "Block UI"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          dispatch(deleteShopThunk({ shopId: shop.id, shopName: shop.shopName }))
                        }
                        title="Revoke and delete shop access"
                        aria-label={`Delete ${shop.shopName}`}
                        className="p-2 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-error-container/40 text-light-on-surface-variant hover:text-light-error transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          delete
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Scheduled Payment Block Date & Time (enforced online & offline) */}
                  <div className="flex flex-col lg:flex-row lg:items-center gap-2 pt-3 border-t border-light-outline-variant/60">
                    <div className="flex items-center gap-1.5 text-label-md font-label text-light-on-surface-variant shrink-0">
                      <span className="material-symbols-outlined text-[17px] text-light-primary" aria-hidden="true">
                        event_busy
                      </span>
                      <span>Auto Payment Block Date &amp; Time:</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <input
                        type="datetime-local"
                        value={scheduleDrafts[shop.id] ?? ""}
                        onChange={(e) =>
                          setScheduleDrafts((prev) => ({ ...prev, [shop.id]: e.target.value }))
                        }
                        aria-label={`Payment block date and time for ${shop.shopName}`}
                        className="px-3 py-1.5 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveBlockSchedule(shop)}
                        className="px-3.5 py-1.5 rounded bg-light-primary hover:bg-light-primary-container text-light-on-primary font-label text-label-md transition-colors cursor-pointer"
                      >
                        Set Schedule
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickScheduleOffset(shop, 7)}
                        className="px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface font-label text-label-sm transition-colors cursor-pointer"
                      >
                        +7 Days
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickScheduleOffset(shop, 30)}
                        className="px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface font-label text-label-sm transition-colors cursor-pointer"
                      >
                        +30 Days
                      </button>
                      {(shop.paymentBlockAt || scheduleDrafts[shop.id]) && (
                        <button
                          type="button"
                          onClick={() => applyPaymentSchedule(shop, "", "")}
                          className="px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-sm transition-colors cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Bottom Row: UI Message Control */}
                  <div className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-light-outline-variant/60">
                    <input
                      type="text"
                      value={draft}
                      onChange={(e) =>
                        setMessageDrafts((prev) => ({ ...prev, [shop.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleSaveShopMessage(shop);
                        }
                      }}
                      placeholder={`Message to show on ${shop.shopName}'s UI...`}
                      className="flex-1 px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                    />
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSaveShopMessage(shop)}
                        className="px-4 py-2 rounded bg-light-primary hover:bg-light-primary-container text-light-on-primary font-label text-label-md transition-colors cursor-pointer"
                      >
                        Show on UI
                      </button>
                      {shop.uiMessage && (
                        <button
                          type="button"
                          onClick={() => handleClearShopMessage(shop)}
                          className="px-3.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded bg-light-inverse-surface text-light-inverse-on-surface shadow-lg flex items-center gap-2"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            check_circle
          </span>
          <span className="font-body text-body-md">{toast}</span>
        </div>
      )}
    </div>
  );
}
