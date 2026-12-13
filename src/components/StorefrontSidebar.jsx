import { useEffect } from "react";

const WORKSPACE_ITEMS = [
  { id: "catalog", label: "Catalog", icon: "inventory_2" },
  { id: "inventory", label: "Inventory", icon: "fact_check" },
  { id: "pricing", label: "Pricing", icon: "sell" },
  { id: "billing", label: "Billing", icon: "receipt_long" }
];

const INFO_ITEMS = [{ id: "about", label: "About", icon: "info" }];

/**
 * Left sidebar navigation for the Storefront workspace.
 * Renders as a collapsible sticky rail on tablet/desktop (md+) and a slide-over drawer on mobile.
 */
export const StorefrontSidebar = ({
  activeTab,
  onSelectTab,
  visibleTabs,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile
}) => {
  const workspaceLinks = WORKSPACE_ITEMS.filter((item) => visibleTabs?.[item.id] !== false);
  const infoLinks = INFO_ITEMS.filter((item) => visibleTabs?.[item.id] !== false);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e) => {
      if (e.key === "Escape") onCloseMobile?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, onCloseMobile]);

  const handleSelect = (tabId) => {
    onSelectTab(tabId);
    onCloseMobile?.();
  };

  const renderLinks = (isCollapsed) => (
    <div className="flex-1 flex flex-col gap-5">
      {workspaceLinks.length > 0 && (
        <div className="flex flex-col gap-1">
          {!isCollapsed && (
            <div className="px-2.5 pb-1 font-mono text-[11px] tracking-wider uppercase text-light-on-surface-variant">
              Workspace
            </div>
          )}
          {workspaceLinks.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                title={item.label}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md font-label text-label-md transition-colors cursor-pointer ${
                  active
                    ? "bg-light-primary/12 text-light-primary font-semibold"
                    : "text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[19px] shrink-0" aria-hidden="true">
                  {item.icon}
                </span>
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </div>
      )}

      {infoLinks.length > 0 && (
        <div className="flex flex-col gap-1">
          {!isCollapsed && (
            <div className="px-2.5 pb-1 font-mono text-[11px] tracking-wider uppercase text-light-on-surface-variant">
              Company
            </div>
          )}
          {infoLinks.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                title={item.label}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md font-label text-label-md transition-colors cursor-pointer ${
                  active
                    ? "bg-light-primary/12 text-light-primary font-semibold"
                    : "text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[19px] shrink-0" aria-hidden="true">
                  {item.icon}
                </span>
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop & Tablet Sticky Sidebar */}
      <aside
        aria-label="Storefront navigation"
        className={`hidden md:flex flex-col shrink-0 sticky top-16 h-[calc(100vh-4rem)] bg-light-surface-container-lowest border-r border-light-outline-variant transition-all duration-150 ${
          collapsed ? "w-[72px] p-3" : "w-60 p-4"
        }`}
      >
        {renderLinks(collapsed)}

        <div className="pt-3 border-t border-light-outline-variant/80">
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-md transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[19px] shrink-0" aria-hidden="true">
              {collapsed ? "left_panel_open" : "left_panel_close"}
            </span>
            {!collapsed && <span>Collapse</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-black/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full bg-light-surface-container-lowest border-r border-light-outline-variant p-4 flex flex-col shadow-xl">
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-light-outline-variant/80">
              <span className="font-headline text-title-md text-light-on-surface">
                Menu
              </span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="p-1 rounded text-light-on-surface-variant hover:bg-light-surface-container-low cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
            {renderLinks(false)}
          </aside>
        </div>
      )}
    </>
  );
};
