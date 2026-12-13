import { useEffect, useState } from "react";
const ICON_OPTIONS = [
  "inventory_2",
  "storefront",
  "shopping_bag",
  "local_mall",
  "diamond",
  "palette",
  "bolt",
  "star"
];
const LOGO_BG_OPTIONS = [
  { value: "#F2E5E3", label: "Warm Blush" },
  { value: "#A04533", label: "Terracotta" },
  { value: "#000000", label: "Black" },
  { value: "transparent", label: "No BG" }
];
function optimizeTransparentLogo(file, maxDim = 512) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === "string" ? reader.result : "";
      if (!raw) return resolve("");
      if (file.type === "image/svg+xml" || raw.length < 250 * 1024) {
        return resolve(raw);
      }
      const img = new Image();
      img.onerror = () => resolve(raw);
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round((img.width || maxDim) * scale));
        const height = Math.max(1, Math.round((img.height || maxDim) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(raw);
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const pngUrl = canvas.toDataURL("image/png");
        resolve(pngUrl.length < raw.length ? pngUrl : raw);
      };
      img.src = raw;
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

export const TopNav = ({
  activeTab,
  brand,
  onUpdateBrand,
  onPrimaryAction,
  showPrimaryAction = true,
  showBrandCustomizer = true,
  primaryActionLabel,
  readOnlyMode = false,
  currentUser = null,
  onLogout,
  syncStatus,
  onInstallApp,
  onOpenMobileMenu
}) => {
  const isBilling = activeTab === "billing";
  const [clockNow, setClockNow] = useState(() => new Date());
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
  const [modalOpen, setModalOpen] = useState(false);
  const [nameInput, setNameInput] = useState(brand?.name ?? "");
  const [iconInput, setIconInput] = useState(brand?.icon || "inventory_2");
  const [logoImageInput, setLogoImageInput] = useState(brand?.logoImage || "");
  const [logoBgInput, setLogoBgInput] = useState(brand?.logoBg || "#A04533");
  const openModal = () => {
    if (!showBrandCustomizer) return;
    setNameInput(brand?.name ?? "");
    setIconInput(brand?.icon || "inventory_2");
    setLogoImageInput(brand?.logoImage || "");
    setLogoBgInput(brand?.logoBg || "#A04533");
    setModalOpen(true);
  };
  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const optimized = await optimizeTransparentLogo(file);
    if (optimized) {
      setLogoImageInput(optimized);
    }
  };
  const handleSaveBrand = (e) => {
    e.preventDefault();
    onUpdateBrand({
      name: nameInput.trim(),
      icon: iconInput || "inventory_2",
      logoImage: logoImageInput,
      logoBg: logoBgInput || "#A04533",
      customized: true
    });
    setModalOpen(false);
  };
  const handleResetBrand = () => {
    const defaultName = currentUser?.shopName || "Barkuva";
    setNameInput(defaultName);
    setIconInput("inventory_2");
    setLogoImageInput("");
    setLogoBgInput("#A04533");
    onUpdateBrand({
      name: defaultName,
      icon: "inventory_2",
      logoImage: "",
      logoBg: "#A04533",
      customized: false
    });
    setModalOpen(false);
  };
  return <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant">
      <div className="w-full px-3 sm:px-5 h-16 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container transition-colors cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                menu
              </span>
            </button>
          )}
          <button
    type="button"
    onClick={openModal}
    title="Click to customize logo and brand name"
    className="flex items-center gap-2 px-1.5 py-1 -ml-0.5 rounded-md hover:bg-light-surface-container-low transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary whitespace-nowrap shrink-0 cursor-pointer min-w-0"
  >
            {brand?.logoImage ? (
              <span
                style={
                  brand?.logoBg && brand.logoBg !== "transparent"
                    ? { backgroundColor: brand.logoBg }
                    : undefined
                }
                className={`inline-flex items-center justify-center rounded-md shrink-0 ${
                  brand?.logoBg === "transparent" ? "px-0.5 py-0.5" : "px-2.5 py-1"
                }`}
              >
                <img
                  src={brand.logoImage}
                  alt={brand.name || "Company logo"}
                  className="h-8 sm:h-9 w-auto max-w-[140px] object-contain"
                />
              </span>
            ) : <span className="w-8 h-8 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {brand?.icon || "inventory_2"}
              </span>
            </span>}
            {brand?.name && (
              <span className="font-headline text-title-md sm:text-title-lg text-light-on-surface max-w-[120px] sm:max-w-[200px] truncate">
                {brand.name}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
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

          {onInstallApp && (
            <button
              type="button"
              onClick={onInstallApp}
              title="Download Windows .exe App or Install"
              aria-label="Download .exe"
              className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-md border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[16px] text-light-primary" aria-hidden="true">
                download
              </span>
              <span className="hidden sm:inline">Download .exe</span>
            </button>
          )}

          {currentUser && (
            <div className="inline-flex items-center h-9 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface overflow-hidden shrink-0">
              {syncStatus && (
                <button
                  type="button"
                  onClick={() => {
                    if (syncStatus.isOnline && syncStatus.pendingSyncCount > 0 && !syncStatus.syncing) {
                      syncStatus.onSyncNow?.();
                    }
                  }}
                  title={
                    syncStatus.syncing
                      ? "Syncing offline changes..."
                      : !syncStatus.isOnline
                        ? "Offline mode: bills save locally and auto-sync when online"
                        : syncStatus.pendingSyncCount > 0
                          ? "Click to sync pending offline changes now"
                          : "Connected and synced"
                  }
                  className={`inline-flex items-center gap-1.5 h-full px-2 sm:px-2.5 font-label text-label-sm transition-colors ${
                    syncStatus.syncing
                      ? "bg-light-primary/10 text-light-primary"
                      : !syncStatus.isOnline
                        ? "bg-warning-container text-on-warning-container"
                        : syncStatus.pendingSyncCount > 0
                          ? "bg-light-primary/10 text-light-primary cursor-pointer hover:bg-light-primary/20"
                          : "text-light-on-surface-variant"
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      syncStatus.syncing
                        ? "bg-light-primary animate-pulse"
                        : !syncStatus.isOnline
                          ? "bg-warning"
                          : syncStatus.pendingSyncCount > 0
                            ? "bg-light-primary"
                            : "bg-success"
                    }`}
                  />
                  <span className="hidden sm:inline">
                    {syncStatus.syncing
                      ? "Syncing..."
                      : !syncStatus.isOnline
                        ? syncStatus.pendingSyncCount > 0
                          ? `Offline · ${syncStatus.pendingSyncCount}`
                          : "Offline"
                        : syncStatus.pendingSyncCount > 0
                          ? `Sync ${syncStatus.pendingSyncCount}`
                          : "Online"}
                  </span>
                </button>
              )}

              {syncStatus && (
                <span className="hidden sm:block h-4 w-px bg-light-outline-variant/80 shrink-0" aria-hidden="true" />
              )}

              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 font-label text-label-sm max-w-[110px] lg:max-w-[140px]">
                <span className="truncate">{currentUser.shopName}</span>
              </span>

              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="inline-flex items-center justify-center h-full px-2 border-l border-light-outline-variant/70 text-light-on-surface-variant hover:text-light-error hover:bg-light-error-container/30 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    logout
                  </span>
                </button>
              )}
            </div>
          )}

          {showPrimaryAction && !readOnlyMode && <button
    type="button"
    onClick={onPrimaryAction}
    className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 sm:px-3.5 rounded-md bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
  >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add
            </span>
            <span className="font-label text-label-md sm:text-label-lg">
              {primaryActionLabel || (isBilling ? "New Bill" : "Add Product")}
            </span>
          </button>}
        </div>
      </div>

      {modalOpen && <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    onClick={() => setModalOpen(false)}
  >
          <form
    onSubmit={handleSaveBrand}
    onClick={(e) => e.stopPropagation()}
    className="w-full max-w-md rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-xl p-6 flex flex-col gap-4"
  >
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-title-lg text-light-on-surface">
                Customize Brand
              </h2>
              <button
    type="button"
    onClick={() => setModalOpen(false)}
    aria-label="Close brand settings"
    className="p-1 rounded text-light-on-surface-variant hover:bg-light-surface-container-low cursor-pointer"
  >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">
                Brand / Store Name
              </span>
              <input
    type="text"
    value={nameInput}
    onChange={(e) => setNameInput(e.target.value)}
    placeholder="Leave empty for logo-only"
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
            </label>

            <div className="flex flex-col gap-2">
              <span className="font-label text-label-md text-light-on-surface">
                Choose Icon
              </span>
              <div className="grid grid-cols-4 gap-2">
                {ICON_OPTIONS.map((ic) => {
    const selected = !logoImageInput && iconInput === ic;
    return <button
      key={ic}
      type="button"
      onClick={() => {
        setIconInput(ic);
        setLogoImageInput("");
      }}
      className={`h-10 rounded border flex items-center justify-center transition-colors cursor-pointer ${selected ? "bg-light-primary text-light-on-primary border-light-primary" : "bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant hover:bg-light-surface-container-low"}`}
    >
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                        {ic}
                      </span>
                    </button>;
  })}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="font-label text-label-md text-light-on-surface">
                Or Upload Custom Logo
              </span>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md cursor-pointer">
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    upload
                  </span>
                  <span>Upload Image</span>
                  <input
    type="file"
    accept="image/*"
    onChange={handleImageUpload}
    className="hidden"
  />
                </label>
                {logoImageInput && <div className="flex items-center gap-3">
                    <div
                      style={
                        logoBgInput && logoBgInput !== "transparent"
                          ? { backgroundColor: logoBgInput }
                          : undefined
                      }
                      className={`px-2.5 py-1.5 rounded border border-light-outline-variant flex items-center justify-center ${
                        logoBgInput === "transparent" ? "bg-white" : ""
                      }`}
                    >
                      <img
                        src={logoImageInput}
                        alt="Company emblem preview"
                        className="h-10 w-auto max-w-[150px] object-contain"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setLogoImageInput("")}
                      className="text-body-sm text-light-error hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Emblem Background:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {LOGO_BG_OPTIONS.map((opt) => {
                    const active = logoBgInput === opt.value;
                    const isNone = opt.value === "transparent";
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setLogoBgInput(opt.value)}
                        title={opt.label}
                        aria-label={`Select emblem background: ${opt.label}`}
                        aria-pressed={active}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11.5px] font-label transition-all cursor-pointer ${
                          active
                            ? "border-light-primary ring-2 ring-light-primary/25 text-light-on-surface font-semibold bg-light-surface-container-low"
                            : "border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low"
                        }`}
                      >
                        <span
                          style={!isNone ? { backgroundColor: opt.value } : undefined}
                          className={`w-3.5 h-3.5 rounded-full border border-black/15 shrink-0 ${
                            isNone ? "bg-white relative overflow-hidden" : ""
                          }`}
                        />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="font-body text-[11.5px] text-light-on-surface-variant">
                Upload a transparent PNG company emblem so it sits seamlessly across the header, browser tab &amp; bills.
              </p>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-light-outline-variant">
              <button
    type="button"
    onClick={handleResetBrand}
    className="px-3 py-1.5 rounded text-body-sm text-light-on-surface-variant hover:bg-light-surface-container-low cursor-pointer"
  >
                Reset Default
              </button>
              <div className="flex items-center gap-2">
                <button
    type="button"
    onClick={() => setModalOpen(false)}
    className="px-4 py-2 rounded border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low cursor-pointer"
  >
                  Cancel
                </button>
                <button
    type="submit"
    className="px-4 py-2 rounded bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container cursor-pointer"
  >
                  Save
                </button>
              </div>
            </div>
          </form>
        </div>}
    </header>;
};
