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
  setAdminConnected,
  setAdminToast
} from "../store/adminSlice";
import { getShopVoiceUrl, subscribeToStateEvents } from "../utils/api";
import { applyUiTheme } from "../utils/theme";

function formatSeconds(sec) {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function pickRecorderMimeType() {
  if (typeof window === "undefined" || typeof window.MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4"
  ];
  return candidates.find((type) => window.MediaRecorder.isTypeSupported?.(type)) || "";
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read audio data."));
    reader.readAsDataURL(blob);
  });
}

function readAudioDuration(url) {
  return new Promise((resolve) => {
    const audio = new Audio();
    const done = (val) => {
      audio.src = "";
      resolve(val);
    };
    const timer = window.setTimeout(() => done(0), 1500);
    audio.addEventListener("loadedmetadata", () => {
      window.clearTimeout(timer);
      const d = Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0;
      done(d);
    });
    audio.addEventListener("error", () => {
      window.clearTimeout(timer);
      done(0);
    });
    audio.src = url;
  });
}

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
  const [broadcastInput, setBroadcastInput] = useState("");
  const [filter, setFilter] = useState("all");
  const [recordingShopId, setRecordingShopId] = useState(null);
  const [recordingSec, setRecordingSec] = useState(0);
  const [voiceDrafts, setVoiceDrafts] = useState({});
  const [sendingVoiceId, setSendingVoiceId] = useState(null);

  const toastTimerRef = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const recordTimerRef = useRef(null);
  const recordStartRef = useRef(0);
  const voiceDraftsRef = useRef({});

  useEffect(() => {
    voiceDraftsRef.current = voiceDrafts;
  }, [voiceDrafts]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      Object.values(voiceDraftsRef.current).forEach((d) => {
        if (d?.previewUrl) URL.revokeObjectURL(d.previewUrl);
      });
    };
  }, []);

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

  // Seed message draft inputs for new shops without overwriting unsaved edits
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
  }, [shops]);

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

  const stopRecordingMedia = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const handleStartVoiceRecord = async (shop) => {
    if (recordingShopId === shop.id) {
      stopRecordingMedia();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === "undefined") {
      dispatch(setAdminToast("Mic recording not supported here — upload an audio file instead."));
      return;
    }
    if (recordingShopId) {
      stopRecordingMedia();
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickRecorderMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      const chunks = [];
      recordStartRef.current = Date.now();
      setRecordingShopId(shop.id);
      setRecordingSec(0);

      recordTimerRef.current = window.setInterval(() => {
        setRecordingSec(Math.max(0, Math.round((Date.now() - recordStartRef.current) / 1000)));
      }, 250);

      recorder.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) {
          chunks.push(evt.data);
        }
      };

      recorder.onstop = async () => {
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setRecordingShopId(null);

        const elapsedSec = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        const finalMime = (recorder.mimeType || mimeType || "audio/webm").split(";")[0].toLowerCase();
        const blob = new Blob(chunks, { type: finalMime });
        if (!blob.size) return;
        if (blob.size > 3.8 * 1024 * 1024) {
          dispatch(setAdminToast("Recording is larger than 3.8 MB. Please record a shorter clip."));
          return;
        }

        try {
          const audioData = await blobToDataUrl(blob);
          const previewUrl = URL.createObjectURL(blob);
          setVoiceDrafts((prev) => {
            if (prev[shop.id]?.previewUrl) URL.revokeObjectURL(prev[shop.id].previewUrl);
            return {
              ...prev,
              [shop.id]: { audioData, mimeType: finalMime, durationSec: elapsedSec, previewUrl }
            };
          });
        } catch {
          dispatch(setAdminToast("Could not process recorded audio."));
        }
      };

      recorder.start(250);
    } catch {
      setRecordingShopId(null);
      dispatch(setAdminToast("Microphone permission denied. Allow mic access or upload an audio file."));
    }
  };

  const handlePickVoiceFile = async (shop, file) => {
    if (!file) return;
    if (!file.type.startsWith("audio/")) {
      dispatch(setAdminToast("Please choose a valid audio file."));
      return;
    }
    if (file.size > 3.8 * 1024 * 1024) {
      dispatch(setAdminToast("Audio file exceeds 3.8 MB limit."));
      return;
    }
    try {
      const previewUrl = URL.createObjectURL(file);
      const [audioData, durationSec] = await Promise.all([
        blobToDataUrl(file),
        readAudioDuration(previewUrl)
      ]);
      setVoiceDrafts((prev) => {
        if (prev[shop.id]?.previewUrl) URL.revokeObjectURL(prev[shop.id].previewUrl);
        return {
          ...prev,
          [shop.id]: {
            audioData,
            mimeType: file.type.split(";")[0].toLowerCase(),
            durationSec,
            previewUrl
          }
        };
      });
    } catch {
      dispatch(setAdminToast("Failed to load audio file."));
    }
  };

  const handleDiscardVoiceDraft = (shopId) => {
    setVoiceDrafts((prev) => {
      const next = { ...prev };
      if (next[shopId]?.previewUrl) URL.revokeObjectURL(next[shopId].previewUrl);
      delete next[shopId];
      return next;
    });
  };

  const handleSendShopVoice = async (shop) => {
    const draft = voiceDrafts[shop.id];
    if (!draft) return;
    setSendingVoiceId(shop.id);
    const res = await dispatch(
      controlShopThunk({
        shopId: shop.id,
        payload: {
          uiVoice: {
            audioData: draft.audioData,
            mimeType: draft.mimeType,
            durationSec: draft.durationSec
          }
        },
        notice: `Voice message sent to ${shop.shopName}'s UI`
      })
    );
    setSendingVoiceId(null);
    if (controlShopThunk.fulfilled.match(res)) {
      handleDiscardVoiceDraft(shop.id);
    }
  };

  const handleClearShopVoice = async (shop) => {
    setSendingVoiceId(shop.id);
    await dispatch(
      controlShopThunk({
        shopId: shop.id,
        payload: { uiVoice: null },
        notice: `Cleared voice message for ${shop.shopName}`
      })
    );
    setSendingVoiceId(null);
  };

  const handleToggleBlock = (shop) => {
    const nextBlocked = !shop.blocked;
    dispatch(
      controlShopThunk({
        shopId: shop.id,
        payload: {
          blocked: nextBlocked,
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
              const voiceDraft = voiceDrafts[shop.id] || null;
              const isRecordingThis = recordingShopId === shop.id;
              const isSendingVoice = sendingVoiceId === shop.id;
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

                  {/* Individual Voice Message Control */}
                  <div className="flex flex-col gap-2.5 pt-3 border-t border-light-outline-variant/60">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-label-md font-label text-light-on-surface-variant">
                        <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">
                          mic
                        </span>
                        <span>Individual Voice to {shop.shopName}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleStartVoiceRecord(shop)}
                          disabled={isSendingVoice}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-label text-label-md transition-colors cursor-pointer disabled:opacity-60 ${
                            isRecordingThis
                              ? "bg-light-error text-white hover:opacity-90"
                              : "border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface"
                          }`}
                        >
                          <span
                            className={`material-symbols-outlined text-[18px] ${
                              isRecordingThis ? "animate-pulse" : ""
                            }`}
                            aria-hidden="true"
                          >
                            {isRecordingThis ? "stop_circle" : "mic"}
                          </span>
                          <span>
                            {isRecordingThis
                              ? `Stop (${formatSeconds(recordingSec)})`
                              : "Record Voice"}
                          </span>
                        </button>

                        {!isRecordingThis && (
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md transition-colors cursor-pointer">
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                              upload_file
                            </span>
                            <span>Audio File</span>
                            <input
                              type="file"
                              accept="audio/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                handlePickVoiceFile(shop, f);
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </div>

                    {voiceDraft && (
                      <div className="flex flex-wrap items-center gap-2.5 p-2.5 rounded bg-light-primary-container/15 border border-light-primary/30">
                        <span className="text-label-sm font-label text-light-primary">
                          Ready ({formatSeconds(voiceDraft.durationSec)})
                        </span>
                        <audio controls src={voiceDraft.previewUrl} className="h-8 flex-1 min-w-[180px]" />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isSendingVoice}
                            onClick={() => handleSendShopVoice(shop)}
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded bg-light-primary hover:bg-light-primary-container text-light-on-primary font-label text-label-md transition-colors cursor-pointer disabled:opacity-60"
                          >
                            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                              send
                            </span>
                            <span>{isSendingVoice ? "Sending..." : "Send Voice"}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSendingVoice}
                            onClick={() => handleDiscardVoiceDraft(shop.id)}
                            className="px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
                          >
                            Discard
                          </button>
                        </div>
                      </div>
                    )}

                    {shop.uiVoice?.id && !voiceDraft && (
                      <div className="flex flex-wrap items-center gap-2.5 p-2.5 rounded bg-light-surface-container-lowest border border-light-outline-variant">
                        <span className="inline-flex items-center gap-1 text-label-sm font-label text-success">
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            graphic_eq
                          </span>
                          <span>
                            Live on UI ({formatSeconds(shop.uiVoice.durationSec)})
                          </span>
                        </span>
                        <audio
                          key={shop.uiVoice.id}
                          controls
                          src={getShopVoiceUrl(shop.id, shop.uiVoice.id)}
                          className="h-8 flex-1 min-w-[180px]"
                        />
                        <button
                          type="button"
                          disabled={isSendingVoice}
                          onClick={() => handleClearShopVoice(shop)}
                          className="px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-error-container/40 hover:text-light-error text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
                        >
                          Clear Voice
                        </button>
                      </div>
                    )}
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
