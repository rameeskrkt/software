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
  deleteShopThunk,
  fetchAdminState,
  forceAdminSessionEnded,
  respondLoginRequestThunk,
  revokeAdminSessionThunk,
  revokeOtherAdminSessionsThunk,
  setAdminConnected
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
    persistentDb,
    connected,
    adminOnlineCount,
    adminSessions,
    onlineShopSessions,
    errorMsg,
    toast
  } = useSelector((s) => s.admin);

  // Local UI/form state (kept outside Redux)
  const [adminPasswordInput, setAdminPasswordInput] = useState("");
  const [showAdminPw, setShowAdminPw] = useState(false);
  const [messageDrafts, setMessageDrafts] = useState({});
  const [scheduleDrafts, setScheduleDrafts] = useState({});
  const [broadcastInput, setBroadcastInput] = useState("");
  const [filter, setFilter] = useState("all");
  const [activeSection, setActiveSection] = useState("shops");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [shopSearch, setShopSearch] = useState("");
  const [requestShopNames, setRequestShopNames] = useState({});
  const [respondingId, setRespondingId] = useState(null);
  const [revokingId, setRevokingId] = useState(null);
  const [clockNow, setClockNow] = useState(() => new Date());
  const [currentSessionId, setCurrentSessionId] = useState("");

  const toastTimerRef = useRef(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const formattedDate = clockNow.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
  const formattedTime = clockNow.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true
  });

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
    document.title = "Admin Dashboard";
    const link = document.getElementById("app-favicon");
    if (link) link.setAttribute("href", "/favicon-admin.svg");
  }, []);

  useEffect(() => {
    dispatch(checkAdminSession());
  }, [dispatch]);

  useEffect(() => {
    if (!authenticated) return;
    dispatch(fetchAdminState());

    const unsub = subscribeToStateEvents(
      (msg) => {
        if (msg?.type === "admin_session_revoked") {
          dispatch(forceAdminSessionEnded("Your backend session was permanently removed."));
          return;
        }
        if (msg?.type === "admin_tab_closed") {
          dispatch(forceAdminSessionEnded("This backend tab was closed from another session."));
          return;
        }
        if (msg?.sessionId) setCurrentSessionId(msg.sessionId);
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

  const distinctAdminIps = useMemo(() => {
    return new Set((adminSessions || []).map((s) => s.ip).filter(Boolean)).size;
  }, [adminSessions]);

  const deviceIconName = (deviceType) => {
    if (deviceType === "mobile") return "smartphone";
    if (deviceType === "tablet") return "tablet_mac";
    return "computer";
  };

  const filteredShops = useMemo(() => {
    const q = shopSearch.trim().toLowerCase();
    return shops.filter((s) => {
      if (filter === "online" && !s.online) return false;
      if (filter === "blocked" && !s.blocked) return false;
      if (q) {
        const nameMatch = String(s.shopName || "").toLowerCase().includes(q);
        const emailMatch = String(s.email || "").toLowerCase().includes(q);
        if (!nameMatch && !emailMatch) return false;
      }
      return true;
    });
  }, [shops, filter, shopSearch]);

  const searchedShops = useMemo(() => {
    const q = shopSearch.trim().toLowerCase();
    if (!q) return shops;
    return shops.filter(
      (s) =>
        String(s.shopName || "").toLowerCase().includes(q) ||
        String(s.email || "").toLowerCase().includes(q)
    );
  }, [shops, shopSearch]);

  const handleAdminLogin = async (e) => {
    e.preventDefault();
    if (!adminPasswordInput) return;
    const res = await dispatch(adminLoginThunk(adminPasswordInput));
    if (adminLoginThunk.fulfilled.match(res)) {
      setAdminPasswordInput("");
      setShowAdminPw(false);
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
                Admin Dashboard Login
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
        <div className="w-full px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                shield_lock
              </span>
            </span>
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-headline text-title-lg text-light-on-surface truncate">
                Admin Dashboard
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

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div
              title={clockNow.toLocaleString()}
              className="hidden md:flex flex-col items-end justify-center leading-tight pr-2.5 border-r border-light-outline-variant/70 select-none shrink-0"
            >
              <span className="font-headline text-[13px] font-semibold tracking-tight text-light-on-surface tabular-nums whitespace-nowrap">
                {formattedTime}
              </span>
              <span className="font-label text-[11px] text-light-on-surface-variant whitespace-nowrap">
                {formattedDate}
              </span>
            </div>

            <div
              className="hidden md:inline-flex items-center rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface font-label text-[12px] whitespace-nowrap shrink-0 divide-x divide-light-outline-variant/70"
            >
              <button
                type="button"
                onClick={() => setActiveSection("sessions")}
                title={`${adminOnlineCount} user(s) currently have the Admin Dashboard open — click to view device & IP details`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 tabular-nums transition-colors cursor-pointer rounded-l-md ${
                  activeSection === "sessions"
                    ? "bg-light-primary/15 text-light-primary font-semibold"
                    : "hover:bg-light-surface-container"
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-light-primary" aria-hidden="true" />
                <span>
                  Backend On: <strong>{adminOnlineCount}</strong>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveSection("shops");
                  setFilter("online");
                }}
                title={`${stats.online} shop(s) / user(s) currently online on storefront — click to view`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 tabular-nums hover:bg-light-surface-container transition-colors cursor-pointer"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-success" aria-hidden="true" />
                <span>
                  Users On: <strong>{stats.online}</strong>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveSection("shops");
                  setFilter("all");
                }}
                title={`${stats.total} total registered shop(s) / user(s) — click to view all`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 tabular-nums hover:bg-light-surface-container transition-colors cursor-pointer rounded-r-md"
              >
                <span className="material-symbols-outlined text-[14px] text-light-on-surface-variant" aria-hidden="true">
                  group
                </span>
                <span>
                  Total Users: <strong>{stats.total}</strong>
                </span>
              </button>
            </div>

            <a
              href={storefrontUrl || "/"}
              target={storefrontUrl ? "_blank" : undefined}
              rel={storefrontUrl ? "noopener noreferrer" : undefined}
              title="Open Storefront"
              onClick={(e) => {
                if (!storefrontUrl && onNavigateStorefront) {
                  e.preventDefault();
                  onNavigateStorefront();
                }
              }}
              className="inline-flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                open_in_new
              </span>
              <span className="hidden xl:inline">Open Storefront</span>
            </a>

            <button
              type="button"
              onClick={() => dispatch(adminLogoutThunk())}
              title="Lock Admin Dashboard"
              className="inline-flex items-center gap-1.5 px-2.5 xl:px-3.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-error-container/40 text-light-on-surface hover:text-light-error font-label text-label-md transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                logout
              </span>
              <span className="hidden xl:inline">Lock</span>
            </button>
          </div>
        </div>

        {/* Mobile Clock & Active Users Strip */}
        <div className="flex md:hidden flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-1.5 border-t border-light-outline-variant/60 bg-light-surface-container-low/50 text-[11px] font-label text-light-on-surface-variant">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
            <button
              type="button"
              onClick={() => setActiveSection("sessions")}
              className={`inline-flex items-center gap-1 cursor-pointer hover:text-light-on-surface ${
                activeSection === "sessions" ? "text-light-primary font-semibold" : ""
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-light-primary" aria-hidden="true" />
              Backend On: <strong className="text-light-on-surface">{adminOnlineCount}</strong>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSection("shops");
                setFilter("online");
              }}
              className="inline-flex items-center gap-1 cursor-pointer hover:text-light-on-surface"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-success" aria-hidden="true" />
              Users On: <strong className="text-light-on-surface">{stats.online}</strong>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSection("shops");
                setFilter("all");
              }}
              className="inline-flex items-center gap-1 cursor-pointer hover:text-light-on-surface"
            >
              Total Users: <strong className="text-light-on-surface">{stats.total}</strong>
            </button>
          </div>
          <span className="tabular-nums text-light-on-surface font-medium whitespace-nowrap">
            {formattedTime} · {formattedDate}
          </span>
        </div>

        {/* Mobile Section Switcher */}
        <nav
          aria-label="Backend sections mobile"
          className="flex md:hidden items-center gap-1 px-4 pb-2.5 pt-2 border-t border-light-outline-variant/60 overflow-x-auto"
        >
          {[
            { id: "shops", label: "Shops", icon: "storefront", count: stats.total },
            { id: "requests", label: "Requests", icon: "mark_email_unread", count: pendingRequests.length, highlight: pendingRequests.length > 0 },
            { id: "sessions", label: "Live Devices", icon: "devices", count: adminOnlineCount },
            { id: "payments", label: "Payments", icon: "event_busy", count: stats.blocked },
            { id: "messages", label: "Messages", icon: "campaign", count: 0 }
          ].map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? "bg-light-primary text-light-on-primary"
                    : "bg-light-surface-container-low text-light-on-surface-variant hover:text-light-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  {item.icon}
                </span>
                <span>{item.label}</span>
                {item.count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[11px] tabular-nums ${
                      active
                        ? "bg-white/20 text-white"
                        : item.highlight
                          ? "bg-light-primary text-light-on-primary"
                          : "bg-light-surface-container-lowest text-light-on-surface"
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Left Sidebar (Desktop) */}
        <aside
          aria-label="Backend navigation"
          className={`hidden md:flex flex-col shrink-0 bg-light-surface-container-lowest border-r border-light-outline-variant transition-all duration-150 ${
            sidebarCollapsed ? "w-[72px] p-3" : "w-64 p-4"
          }`}
        >
          <div className="flex-1 flex flex-col gap-5">
            {/* Group: ACCESS */}
            <div className="flex flex-col gap-1">
              {!sidebarCollapsed && (
                <div className="px-2.5 pb-1 font-mono text-[11px] tracking-wider uppercase text-light-on-surface-variant">
                  Access
                </div>
              )}
              <button
                type="button"
                onClick={() => setActiveSection("shops")}
                title="Authorized Shops"
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md font-label text-label-md transition-colors cursor-pointer ${
                  activeSection === "shops"
                    ? "bg-light-primary/12 text-light-primary font-semibold"
                    : "text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="material-symbols-outlined text-[19px] shrink-0" aria-hidden="true">
                    storefront
                  </span>
                  {!sidebarCollapsed && <span className="truncate">Authorized Shops</span>}
                </span>
                {!sidebarCollapsed && (
                  <span className="px-2 py-0.5 rounded-full bg-light-surface-container-low border border-light-outline-variant font-mono text-[11px] text-light-on-surface tabular-nums">
                    {stats.total}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveSection("requests")}
                title="Login Requests"
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md font-label text-label-md transition-colors cursor-pointer ${
                  activeSection === "requests"
                    ? "bg-light-primary/12 text-light-primary font-semibold"
                    : "text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="material-symbols-outlined text-[19px] shrink-0" aria-hidden="true">
                    mark_email_unread
                  </span>
                  {!sidebarCollapsed && <span className="truncate">Login Requests</span>}
                </span>
                {!sidebarCollapsed && pendingRequests.length > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-light-primary text-light-on-primary font-mono text-[11px] tabular-nums">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
                    {pendingRequests.length}
                  </span>
                )}
              </button>
            </div>

            {/* Group: MANAGE */}
            <div className="flex flex-col gap-1">
              {!sidebarCollapsed && (
                <div className="px-2.5 pb-1 font-mono text-[11px] tracking-wider uppercase text-light-on-surface-variant">
                  Manage
                </div>
              )}
              <button
                type="button"
                onClick={() => setActiveSection("payments")}
                title="Payment Blocks"
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md font-label text-label-md transition-colors cursor-pointer ${
                  activeSection === "payments"
                    ? "bg-light-primary/12 text-light-primary font-semibold"
                    : "text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="material-symbols-outlined text-[19px] shrink-0" aria-hidden="true">
                    event_busy
                  </span>
                  {!sidebarCollapsed && <span className="truncate">Payment Blocks</span>}
                </span>
                {!sidebarCollapsed && stats.blocked > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-light-error-container text-on-error-container font-mono text-[11px] tabular-nums">
                    {stats.blocked}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveSection("messages")}
                title="UI Messages"
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md font-label text-label-md transition-colors cursor-pointer ${
                  activeSection === "messages"
                    ? "bg-light-primary/12 text-light-primary font-semibold"
                    : "text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="material-symbols-outlined text-[19px] shrink-0" aria-hidden="true">
                    campaign
                  </span>
                  {!sidebarCollapsed && <span className="truncate">UI Messages</span>}
                </span>
              </button>
            </div>

            {/* Group: MONITOR */}
            <div className="flex flex-col gap-1">
              {!sidebarCollapsed && (
                <div className="px-2.5 pb-1 font-mono text-[11px] tracking-wider uppercase text-light-on-surface-variant">
                  Monitor
                </div>
              )}
              <button
                type="button"
                onClick={() => setActiveSection("sessions")}
                title="Live Devices & IPs"
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md font-label text-label-md transition-colors cursor-pointer ${
                  activeSection === "sessions"
                    ? "bg-light-primary/12 text-light-primary font-semibold"
                    : "text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="material-symbols-outlined text-[19px] shrink-0" aria-hidden="true">
                    devices
                  </span>
                  {!sidebarCollapsed && <span className="truncate">Live Devices</span>}
                </span>
                {!sidebarCollapsed && (
                  <span className="px-2 py-0.5 rounded-full bg-light-surface-container-low border border-light-outline-variant font-mono text-[11px] text-light-on-surface tabular-nums">
                    {adminOnlineCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-light-outline-variant/80">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[19px] shrink-0" aria-hidden="true">
                {sidebarCollapsed ? "left_panel_open" : "left_panel_close"}
              </span>
              {!sidebarCollapsed && <span>Collapse</span>}
            </button>
          </div>
        </aside>

        {/* Main Content Workspace */}
        <main className="flex-1 w-full min-w-0 px-4 sm:px-8 py-gutter-xl pb-24 flex flex-col gap-gutter-lg">
          {!persistentDb && (
            <div className="p-3.5 rounded-md bg-warning-container border border-warning/30 text-on-warning-container text-body-sm flex items-start gap-2.5">
              <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">warning</span>
              <div>
                <strong>Temporary File Storage Active:</strong> Set <code className="font-mono">DATABASE_URL</code> (PostgreSQL) in your server environment so approved shops never reset when the server sleeps or redeploys.
              </div>
            </div>
          )}

          {pendingRequests.length > 0 && activeSection !== "requests" && (
            <div className="p-3.5 rounded-md bg-light-primary/10 border border-light-primary/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-body-sm text-light-on-surface">
                <span className="w-2 h-2 rounded-full bg-light-primary animate-pulse shrink-0" />
                <span>
                  <strong>{pendingRequests.length}</strong> pending Google login request
                  {pendingRequests.length === 1 ? "" : "s"} waiting for your approval
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection("requests")}
                className="px-3.5 py-1.5 rounded bg-light-primary hover:bg-light-primary-container text-light-on-primary font-label text-label-sm transition-colors cursor-pointer"
              >
                Review Requests
              </button>
            </div>
          )}

          {/* SECTION: AUTHORIZED SHOPS */}
          {activeSection === "shops" && (
            <>
              <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <h1 className="font-headline text-headline-lg text-light-on-surface">
                    Authorized Shops
                  </h1>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    Monitor online status and manage approved store access.
                  </p>
                </div>
                {shops.length > 0 && (
                  <div className="relative w-full sm:w-64">
                    <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                      search
                    </span>
                    <input
                      type="search"
                      value={shopSearch}
                      onChange={(e) => setShopSearch(e.target.value)}
                      placeholder="Search shop or email..."
                      className="w-full pl-9 pr-3 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                    />
                  </div>
                )}
              </section>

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

              {filteredShops.length === 0 ? (
                <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-12 text-center space-y-2">
                  <span className="material-symbols-outlined text-[36px] text-light-on-surface-variant">
                    storefront
                  </span>
                  <h2 className="font-headline text-title-md text-light-on-surface">
                    {shops.length === 0 ? "No authorized shops yet" : "No matching shops"}
                  </h2>
                  <p className="font-body text-body-md text-light-on-surface-variant max-w-md mx-auto">
                    {shops.length === 0
                      ? "When a user signs in with Google on the storefront, open Login Requests and click Allow to authorize their shop."
                      : "Try clearing the search or choosing a different filter."}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredShops.map((shop) => (
                    <article
                      key={shop.id}
                      className={`rounded-md border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                        shop.blocked
                          ? "bg-light-error-container/25 border-light-error/40"
                          : "bg-light-surface-container-lowest border-light-outline-variant"
                      }`}
                    >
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
                          <div className="text-body-sm text-light-on-surface-variant">
                            Last login: {formatDateTime(shop.lastLoginAt)} ({shop.loginCount || 0}x)
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleBlock(shop)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded font-label text-label-sm transition-colors cursor-pointer ${
                            shop.blocked
                              ? "bg-success hover:bg-success/90 text-on-success"
                              : "bg-light-error hover:bg-light-error/90 text-light-on-error"
                          }`}
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            {shop.blocked ? "lock_open" : "block"}
                          </span>
                          <span>{shop.blocked ? "Unblock" : "Block"}</span>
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
                    </article>
                  ))}
                </div>
              )}
            </>
          )}

          {/* SECTION: LOGIN REQUESTS */}
          {activeSection === "requests" && (
            <>
              <section className="flex flex-col gap-1">
                <h1 className="font-headline text-headline-lg text-light-on-surface">
                  Login Requests
                </h1>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  Review Google Sign-In requests and allow or decline access for each shop.
                </p>
              </section>

              <section
                aria-label="Email login requests"
                className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5 space-y-4 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-light-outline-variant/70">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px] text-light-primary" aria-hidden="true">
                      mark_email_unread
                    </span>
                    <h2 className="font-headline text-title-md text-light-on-surface">
                      Pending Approvals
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
                        ? `${pendingRequests.length} Pending`
                        : "All Caught Up"}
                    </span>
                  </span>
                </div>

                {pendingRequests.length === 0 ? (
                  <div className="py-8 text-center space-y-1.5">
                    <span className="material-symbols-outlined text-[32px] text-light-on-surface-variant">
                      inbox
                    </span>
                    <p className="font-body text-body-md text-light-on-surface-variant">
                      No pending login requests right now. New requests appear here live.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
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
                            </div>
                            <p className="font-body text-body-sm text-light-on-surface-variant">
                              {reqItem.googleName ? `${reqItem.googleName} · ` : ""}Requested at{" "}
                              {formatDateTime(reqItem.createdAt)} · Shop Name:{" "}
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
            </>
          )}

          {/* SECTION: PAYMENT BLOCKS */}
          {activeSection === "payments" && (
            <>
              <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <h1 className="font-headline text-headline-lg text-light-on-surface">
                    Payment Blocks &amp; Schedules
                  </h1>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    Block or unblock a shop immediately, or schedule automatic payment due blocks.
                  </p>
                </div>
                {shops.length > 0 && (
                  <div className="relative w-full sm:w-64">
                    <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                      search
                    </span>
                    <input
                      type="search"
                      value={shopSearch}
                      onChange={(e) => setShopSearch(e.target.value)}
                      placeholder="Search shop or email..."
                      className="w-full pl-9 pr-3 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                    />
                  </div>
                )}
              </section>

              {searchedShops.length === 0 ? (
                <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-10 text-center text-body-md text-light-on-surface-variant">
                  {shops.length === 0 ? "No authorized shops yet." : "No matching shops found."}
                </div>
              ) : (
                <div className="space-y-3">
                  {searchedShops.map((shop) => (
                    <article
                      key={shop.id}
                      className={`rounded-md border p-5 space-y-3.5 transition-colors ${
                        shop.blocked
                          ? "bg-light-error-container/25 border-light-error/40"
                          : "bg-light-surface-container-lowest border-light-outline-variant"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <h3 className="font-headline text-title-md text-light-on-surface truncate">
                            {shop.shopName}
                          </h3>
                          {shop.email && (
                            <span className="font-mono text-mono-sm text-light-on-surface-variant">
                              ({shop.email})
                            </span>
                          )}
                          {shop.blocked ? (
                            <span className="px-2.5 py-0.5 rounded-full font-label text-label-sm bg-light-error-container text-on-error-container">
                              UI Blocked
                            </span>
                          ) : shop.paymentBlockAt ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-label text-label-sm bg-warning-container text-on-warning-container">
                              <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                                schedule
                              </span>
                              <span>Due: {formatDateTime(shop.paymentBlockAt)}</span>
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full font-label text-label-sm bg-success-container text-on-success-container">
                              Active
                            </span>
                          )}
                        </div>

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
                      </div>

                      <div className="flex flex-col lg:flex-row lg:items-center gap-2 pt-3 border-t border-light-outline-variant/60">
                        <div className="flex items-center gap-1.5 text-label-md font-label text-light-on-surface-variant shrink-0">
                          <span className="material-symbols-outlined text-[17px] text-light-primary" aria-hidden="true">
                            event_busy
                          </span>
                          <span>Auto Block Date &amp; Time:</span>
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
                    </article>
                  ))}
                </div>
              )}
            </>
          )}

          {/* SECTION: UI MESSAGES */}
          {activeSection === "messages" && (
            <>
              <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <h1 className="font-headline text-headline-lg text-light-on-surface">
                    UI Messages
                  </h1>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    Push announcements to all shops or send a notice to an individual store.
                  </p>
                </div>
                {shops.length > 0 && (
                  <div className="relative w-full sm:w-64">
                    <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                      search
                    </span>
                    <input
                      type="search"
                      value={shopSearch}
                      onChange={(e) => setShopSearch(e.target.value)}
                      placeholder="Search shop or email..."
                      className="w-full pl-9 pr-3 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant text-body-sm text-light-on-surface focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                    />
                  </div>
                )}
              </section>

              {shops.length > 0 && (
                <form
                  onSubmit={handleBroadcastAll}
                  className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shadow-sm"
                >
                  <div className="flex items-center gap-2 font-label text-label-md text-light-on-surface shrink-0">
                    <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
                      campaign
                    </span>
                    <span>All Shops</span>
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

              {searchedShops.length === 0 ? (
                <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-10 text-center text-body-md text-light-on-surface-variant">
                  {shops.length === 0 ? "No authorized shops yet." : "No matching shops found."}
                </div>
              ) : (
                <div className="space-y-3">
                  {searchedShops.map((shop) => {
                    const draft = messageDrafts[shop.id] ?? "";
                    return (
                      <article
                        key={shop.id}
                        className="rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-4 sm:p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-headline text-title-md text-light-on-surface">
                              {shop.shopName}
                            </h3>
                            {shop.email && (
                              <span className="font-mono text-mono-sm text-light-on-surface-variant">
                                ({shop.email})
                              </span>
                            )}
                          </div>
                          {shop.uiMessage && (
                            <span className="px-2.5 py-0.5 rounded-full bg-light-primary/10 text-light-primary font-label text-label-sm">
                              Active Notice
                            </span>
                          )}
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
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
            </>
          )}

          {activeSection === "sessions" && (
            <>
              <header>
                <h1 className="font-headline text-headline-md text-light-on-surface">
                  Live Devices &amp; Active IPs
                </h1>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  Real-time count, device names, and IP addresses of everyone currently keeping Backend or Storefront open.
                </p>
              </header>

              <section className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
                <div className="rounded-md bg-light-surface-container-lowest border border-light-primary/40 p-4 flex items-center justify-between">
                  <div>
                    <div className="font-label text-label-sm text-light-on-surface-variant">
                      Backend On (Admins)
                    </div>
                    <div className="font-headline text-headline-md text-light-on-surface tabular-nums mt-1">
                      {adminOnlineCount}
                    </div>
                  </div>
                  <span className="material-symbols-outlined text-light-primary text-[22px]">
                    devices
                  </span>
                </div>

                <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 flex items-center justify-between">
                  <div>
                    <div className="font-label text-label-sm text-light-on-surface-variant">
                      Unique Backend IPs
                    </div>
                    <div className="font-headline text-headline-md text-light-on-surface tabular-nums mt-1">
                      {distinctAdminIps}
                    </div>
                  </div>
                  <span className="material-symbols-outlined text-light-primary text-[22px]">
                    lan
                  </span>
                </div>

                <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 flex items-center justify-between">
                  <div>
                    <div className="font-label text-label-sm text-light-on-surface-variant">
                      Storefront Users On
                    </div>
                    <div className="font-headline text-headline-md text-success tabular-nums mt-1">
                      {onlineShopSessions.length}
                    </div>
                  </div>
                  <span className="material-symbols-outlined text-success text-[22px]">
                    wifi
                  </span>
                </div>
              </section>

              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-headline text-title-md text-light-on-surface">
                    Backend Active Sessions ({adminSessions.length})
                  </h2>
                  {adminSessions.some(
                    (s) =>
                      !(
                        currentSessionId &&
                        (s.id === currentSessionId ||
                          (Array.isArray(s.sessionIds) && s.sessionIds.includes(currentSessionId)))
                      )
                  ) && (
                    <button
                      type="button"
                      disabled={revokingId === "__all__"}
                      onClick={async () => {
                        setRevokingId("__all__");
                        await dispatch(revokeOtherAdminSessionsThunk(currentSessionId));
                        setRevokingId(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-error hover:bg-light-error/90 text-light-on-error font-label text-label-sm transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        person_remove
                      </span>
                      <span>{revokingId === "__all__" ? "Removing..." : "Remove All Others"}</span>
                    </button>
                  )}
                </div>

                {adminSessions.length === 0 ? (
                  <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-8 text-center text-body-md text-light-on-surface-variant">
                    Connecting live backend session stream...
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {adminSessions.map((sess) => {
                      const isSelf =
                        currentSessionId &&
                        (sess.id === currentSessionId ||
                          (Array.isArray(sess.sessionIds) &&
                            sess.sessionIds.includes(currentSessionId)));
                      return (
                        <article
                          key={sess.id}
                          className={`rounded-md border p-4 bg-light-surface-container-lowest flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            isSelf ? "border-light-primary/50" : "border-light-outline-variant"
                          }`}
                        >
                          <div className="flex items-start sm:items-center gap-3 min-w-0">
                            <span className="w-10 h-10 rounded-md bg-light-surface-container-low text-light-primary flex items-center justify-center shrink-0">
                              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                                {deviceIconName(sess.deviceType)}
                              </span>
                            </span>
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="font-headline text-title-md text-light-on-surface">
                                  {sess.deviceName}
                                </h3>
                                {isSelf && (
                                  <span className="px-2 py-0.5 rounded-full bg-light-primary/12 text-light-primary font-label text-label-sm">
                                    This Device
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                                  <span className="w-1.5 h-1.5 rounded-full bg-success" />
                                  Active
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-light-on-surface-variant">
                                <span className="inline-flex items-center gap-1 font-mono text-light-on-surface">
                                  <span className="material-symbols-outlined text-[15px] text-light-primary" aria-hidden="true">
                                    public
                                  </span>
                                  IP: {sess.ip}
                                </span>
                                <span>OS: {sess.os}</span>
                                <span>Browser: {sess.browser}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                            <div className="text-body-sm text-light-on-surface-variant sm:text-right">
                              <div>Opened: {formatDateTime(sess.connectedAt)}</div>
                            </div>
                            {!isSelf && (
                              <button
                                type="button"
                                disabled={revokingId === sess.id || revokingId === "__all__"}
                                onClick={async () => {
                                  setRevokingId(sess.id);
                                  await dispatch(
                                    revokeAdminSessionThunk({
                                      sessionId: sess.id,
                                      keepSseId: currentSessionId,
                                      label: `${sess.deviceName} (${sess.ip})`
                                    })
                                  );
                                  setRevokingId(null);
                                }}
                                title="Permanently disconnect & revoke this session"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-error/40 bg-light-error-container/50 hover:bg-light-error text-light-error hover:text-light-on-error font-label text-label-sm transition-colors cursor-pointer disabled:opacity-60"
                              >
                                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                                  delete_forever
                                </span>
                                <span>{revokingId === sess.id ? "Removing..." : "Remove"}</span>
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="space-y-3 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-title-md text-light-on-surface">
                    Storefront Online Devices ({onlineShopSessions.length})
                  </h2>
                </div>

                {onlineShopSessions.length === 0 ? (
                  <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-8 text-center text-body-md text-light-on-surface-variant">
                    No shops are currently online on the storefront.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {onlineShopSessions.map((sess) => (
                      <article
                        key={sess.id}
                        className="rounded-md border border-light-outline-variant p-4 bg-light-surface-container-lowest flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-start sm:items-center gap-3 min-w-0">
                          <span className="w-10 h-10 rounded-md bg-success-container/60 text-on-success-container flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                              {deviceIconName(sess.deviceType)}
                            </span>
                          </span>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-headline text-title-md text-light-on-surface">
                                {sess.shopName}
                              </h3>
                              {sess.email && (
                                <span className="font-mono text-mono-sm text-light-on-surface-variant">
                                  {sess.email}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                                <span className="w-1.5 h-1.5 rounded-full bg-success" />
                                Online
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-light-on-surface-variant">
                              <span>Device: <strong className="text-light-on-surface font-medium">{sess.deviceName}</strong></span>
                              <span className="inline-flex items-center gap-1 font-mono text-light-on-surface">
                                <span className="material-symbols-outlined text-[15px] text-light-primary" aria-hidden="true">
                                  public
                                </span>
                                IP: {sess.ip}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="text-body-sm text-light-on-surface-variant sm:text-right shrink-0">
                          <div>Connected: {formatDateTime(sess.connectedAt)}</div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      </div>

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
