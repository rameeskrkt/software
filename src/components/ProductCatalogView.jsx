import { useEffect, useMemo, useState } from "react";
import { calcMargin } from "../utils/export";
import { ProductThumbnail } from "./ProductThumbnail";
import { StatusBadge } from "./StatusBadge";
export const ProductCatalogView = ({
  products,
  onEditProduct,
  onDeleteProduct,
  currencySymbol = "₹",
  lowStockThreshold = 10,
  catalogTitle = "Product Catalog",
  catalogSubtitle = "Manage SKUs, unit costs, retail pricing, and stock levels across your categories."
}) => {
  const [activeCategory, setActiveCategory] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState("asc");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [showLowStockOnly, setShowLowStockOnly] = useState(false);

  const dynamicCategories = useMemo(() => {
    const seen = new Set();
    for (const p of products) {
      const cat = String(p.category || "").trim();
      if (cat) seen.add(cat);
    }
    return [...seen];
  }, [products]);

  useEffect(() => {
    if (activeCategory !== "All" && !dynamicCategories.includes(activeCategory)) {
      setActiveCategory("All");
    }
  }, [activeCategory, dynamicCategories]);

  const kpis = useMemo(() => {
    const total = products.length;
    const categoriesCount = dynamicCategories.length;
    const avgMargin = products.reduce((sum, p) => sum + calcMargin(p.cost, p.retail), 0) / (total || 1);
    const lowStockCount = products.filter(
      (p) => p.stock <= lowStockThreshold
    ).length;
    const outOfStockCount = products.filter((p) => p.stock === 0).length;
    return { total, categoriesCount, avgMargin, lowStockCount, outOfStockCount };
  }, [products, dynamicCategories, lowStockThreshold]);
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      const matchesCat = activeCategory === "All" || p.category === activeCategory;
      const matchesStatus = statusFilter === "All" || p.status === statusFilter;
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        String(p.category || "").toLowerCase().includes(q);
      const matchesLowStock = !showLowStockOnly || p.stock <= lowStockThreshold;
      return matchesCat && matchesStatus && matchesQuery && matchesLowStock;
    });
    if (!sortKey) return list;
    return [...list].sort((a, b) => {
      let valA;
      let valB;
      if (sortKey === "margin") {
        valA = calcMargin(a.cost, a.retail);
        valB = calcMargin(b.cost, b.retail);
      } else {
        valA = a[sortKey];
        valB = b[sortKey];
      }
      if (typeof valA === "string" && typeof valB === "string") {
        const cmp = valA.localeCompare(valB);
        return sortDir === "asc" ? cmp : -cmp;
      }
      const numCmp = Number(valA) - Number(valB);
      return sortDir === "asc" ? numCmp : -numCmp;
    });
  }, [products, activeCategory, statusFilter, searchQuery, sortKey, sortDir, showLowStockOnly, lowStockThreshold]);
  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((prev) => prev === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };
  const clearFilters = () => {
    setActiveCategory("All");
    setStatusFilter("All");
    setSearchQuery("");
    setShowLowStockOnly(false);
  };
  const filterOptions = ["All", ...dynamicCategories];
  return <div className="flex flex-col gap-gutter-lg">
      {
    /* Page Header */
  }
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            {catalogTitle}
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            {catalogSubtitle}
          </p>
        </div>
      </section>

      {
    /* Summary Strip (3 KPI Cards) */
  }
      <section
    aria-label="Catalog summary"
    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-stretch"
  >
        <article
      role="button"
      tabIndex={0}
      onClick={() => {
        clearFilters();
        setSortKey(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          clearFilters();
          setSortKey(null);
        }
      }}
      title="Click to show all products"
      className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1 h-full cursor-pointer select-none hover:shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
    >
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">
              Total Products
            </h2>
            <span
    className="material-symbols-outlined text-[18px] text-light-primary"
    aria-hidden="true"
  >
              inventory_2
            </span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              {kpis.total}
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              across {kpis.categoriesCount} {kpis.categoriesCount === 1 ? "category" : "categories"}
            </span>
          </div>
        </article>

        <article
      role="button"
      tabIndex={0}
      onClick={() => {
        if (sortKey === "margin") {
          setSortDir((d) => d === "desc" ? "asc" : "desc");
        } else {
          setSortKey("margin");
          setSortDir("desc");
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (sortKey === "margin") {
            setSortDir((d) => d === "desc" ? "asc" : "desc");
          } else {
            setSortKey("margin");
            setSortDir("desc");
          }
        }
      }}
      title="Click to sort products by margin"
      className={`p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1 h-full cursor-pointer select-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${sortKey === "margin" ? "ring-2 ring-light-primary shadow-sm" : "hover:shadow-sm"}`}
    >
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">
              Average Margin
            </h2>
            <span
    className="material-symbols-outlined text-[18px] text-light-secondary"
    aria-hidden="true"
  >
              trending_up
            </span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              {kpis.avgMargin.toFixed(1)}%
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              {sortKey === "margin" ? `sorted ${sortDir === "desc" ? "high → low" : "low → high"}` : "retail vs. unit cost"}
            </span>
          </div>
        </article>

        {(() => {
    const stockLevel = kpis.lowStockCount > 0 ? "red" : "green";
    const styles = {
      red: {
        card: "bg-red-50 border-red-300",
        title: "text-red-800",
        iconColor: "text-red-600",
        icon: "error",
        count: "text-red-900",
        sub: "text-red-700"
      },
      green: {
        card: "bg-emerald-50 border-emerald-300",
        title: "text-emerald-800",
        iconColor: "text-emerald-600",
        icon: "check_circle",
        count: "text-emerald-900",
        sub: "text-emerald-700"
      }
    }[stockLevel];
    return <article
      role="button"
      tabIndex={0}
      aria-pressed={showLowStockOnly}
      onClick={() => setShowLowStockOnly((v) => !v)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setShowLowStockOnly((v) => !v);
        }
      }}
      className={`p-5 rounded-md border flex flex-col gap-1 h-full transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${styles.card} ${showLowStockOnly ? "ring-2 ring-light-primary shadow-sm" : "hover:shadow-sm"}`}
    >
          <header className="flex items-center justify-between">
            <h2 className={`font-label text-label-md ${styles.title}`}>
              Low Stock Alerts
            </h2>
            <span
      className={`material-symbols-outlined text-[18px] ${styles.iconColor}`}
      aria-hidden="true"
    >
              {styles.icon}
            </span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className={`font-headline text-headline-lg tabular-nums ${styles.count}`}>
              {kpis.lowStockCount}
            </p>
            <span className={`font-body text-body-sm ${styles.sub}`}>
              {showLowStockOnly ? "showing low stock (click to show all)" : kpis.lowStockCount === 0 ? "all products stocked" : "10 or fewer units (click to view)"}
            </span>
          </div>
        </article>;
  })()}
      </section>

      {
    /* Search & Filter Bar */
  }
      <section
    aria-label="Filter catalog"
    className="flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md"
  >
        <div
    className="flex flex-wrap items-center gap-gutter-sm"
    role="group"
    aria-label="Filter by category"
  >
          {filterOptions.map((cat) => {
    const isActive = activeCategory === cat;
    const count = cat === "All" ? products.length : products.filter((p) => p.category === cat).length;
    return <button
      key={cat}
      type="button"
      aria-pressed={isActive}
      onClick={() => setActiveCategory(cat)}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${isActive ? "bg-light-primary text-light-on-primary" : "bg-light-surface-container-lowest text-light-on-surface-variant border border-light-outline-variant hover:bg-light-surface-container-low hover:text-light-on-surface"}`}
    >
                <span className="font-label text-label-md">
                  {cat === "All" ? "All Products" : cat}
                </span>
                <span className={`font-mono text-[11px] tabular-nums ${isActive ? "text-white/85" : "text-light-on-surface-variant/80"}`}>
                  {count}
                </span>
              </button>;
  })}
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-gutter-sm">
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full sm:w-36 px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
          >
            <option value="All">All Status</option>
            <option value="Active">Active</option>
            <option value="Low Stock">Low Stock</option>
            <option value="Out of Stock">Out of Stock</option>
            <option value="Draft">Draft</option>
          </select>

          <label className="relative flex items-center w-full sm:w-72">
            <span className="sr-only font-label text-label-md">Search products</span>
            <span
    className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute left-3 pointer-events-none"
    aria-hidden="true"
  >
              search
            </span>
            <input
    type="search"
    value={searchQuery}
    onChange={(e) => setSearchQuery(e.target.value)}
    placeholder="Search name, SKU or category..."
    className="w-full pl-9 pr-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface placeholder:text-light-on-surface-variant border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary transition-colors duration-state-change"
  />
          </label>
        </div>
      </section>

      {
    /* Product Table */
  }
      <section aria-label="Products list">
        {/* Mobile Card View (< md) */}
        {filteredProducts.length > 0 && (
          <div className="md:hidden space-y-3">
            {filteredProducts.map((p) => {
              const margin = calcMargin(p.cost, p.retail).toFixed(1);
              return (
                <article
                  key={p.id}
                  onClick={() => onEditProduct(p)}
                  className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 space-y-3 cursor-pointer active:bg-light-surface-container-low"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <ProductThumbnail src={p.image} alt={p.name} category={p.category} />
                      <div className="min-w-0">
                        <div className="font-label text-label-lg text-light-on-surface truncate">
                          {p.name}
                        </div>
                        <div className="font-mono text-mono-sm text-light-on-surface-variant truncate">
                          {p.sku} · {p.category}
                        </div>
                      </div>
                    </div>
                    <StatusBadge status={p.status} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-light-outline-variant/60 text-body-sm">
                    <div>
                      <div className="text-light-on-surface-variant text-[11px]">Retail</div>
                      <div className="font-label text-label-md text-light-on-surface tabular-nums">
                        {currencySymbol}{p.retail.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-light-on-surface-variant text-[11px]">Margin</div>
                      <div className="font-label text-label-md text-light-secondary tabular-nums">
                        {margin}%
                      </div>
                    </div>
                    <div>
                      <div className="text-light-on-surface-variant text-[11px]">Stock</div>
                      <div className="font-label text-label-md text-light-on-surface tabular-nums">
                        {p.stock}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-between pt-2 border-t border-light-outline-variant/60"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      Cost: {currencySymbol}{p.cost.toFixed(2)} · {p.variants} {p.variants === 1 ? "option" : "options"}
                    </span>
                    {confirmDeleteId === p.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteProduct(p.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2.5 py-1 rounded bg-light-error text-light-on-error font-label text-label-sm cursor-pointer"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded border border-light-outline-variant text-light-on-surface-variant font-label text-label-sm cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
                        aria-label={`Delete ${p.name}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-light-on-surface-variant hover:text-light-error hover:bg-light-surface-container-low font-label text-label-sm cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">delete</span>
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <div className={`${filteredProducts.length > 0 ? "hidden md:block" : ""} w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                  {[
    { key: "name", label: "Product", align: "left" },
    { key: "sku", label: "SKU", align: "left" },
    { key: "variants", label: "Variants", align: "left" },
    { key: "cost", label: "Cost", align: "right" },
    { key: "retail", label: "Retail", align: "right" },
    { key: "margin", label: "Margin", align: "right" },
    { key: "stock", label: "Stock", align: "right" },
    { key: "status", label: "Status", align: "left" }
  ].map((col) => {
    const isSorted = sortKey === col.key;
    const ariaSort = isSorted ? sortDir === "asc" ? "ascending" : "descending" : "none";
    return <th
      key={col.key}
      scope="col"
      aria-sort={ariaSort}
      className={`py-3 px-4 ${col.align === "right" ? "text-right" : "text-left"}`}
    >
                        <button
      type="button"
      onClick={() => handleSort(col.key)}
      className={`inline-flex items-center gap-1 font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface cursor-pointer ${col.align === "right" ? "flex-row-reverse" : ""}`}
    >
                          <span>{col.label}</span>
                          {isSorted && <span
      className="material-symbols-outlined text-[14px] text-light-primary"
      aria-hidden="true"
    >
                              {sortDir === "asc" ? "arrow_upward" : "arrow_downward"}
                            </span>}
                        </button>
                      </th>;
  })}
                  <th scope="col" className="py-3 px-4 text-right font-label text-label-md text-light-on-surface-variant">
                    Action
                  </th>
                </tr>
              </thead>

              {filteredProducts.length > 0 && <tbody className="divide-y divide-light-outline-variant">
                  {filteredProducts.map((p) => {
    const margin = calcMargin(p.cost, p.retail).toFixed(1);
    return <tr
      key={p.id}
      tabIndex={0}
      onClick={() => onEditProduct(p)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onEditProduct(p);
        }
      }}
      className="hover:bg-light-surface-container-low transition-colors duration-state-change cursor-pointer focus-visible:outline-none focus-visible:bg-light-surface-container-low"
    >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <ProductThumbnail
      src={p.image}
      alt={p.name}
      category={p.category}
    />
                            <div className="flex flex-col min-w-0">
                              <span className="font-label text-label-lg text-light-on-surface truncate">
                                {p.name}
                              </span>
                              <span className="font-body text-body-sm text-light-on-surface-variant">
                                {p.category}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-mono text-mono-sm text-light-on-surface-variant">
                            {p.sku}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-body text-body-md text-light-on-surface-variant tabular-nums">
                            {p.variants} {p.variants === 1 ? "option" : "options"}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                          <span className="font-body text-body-md text-light-on-surface-variant">
                            {currencySymbol}{p.cost.toFixed(2)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                          <span className="font-label text-label-lg text-light-on-surface">
                            {currencySymbol}{p.retail.toFixed(2)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                          <span className="font-body text-body-md text-light-secondary">
                            {margin}%
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                          <span className="font-body text-body-md text-light-on-surface">
                            {p.stock}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <StatusBadge status={p.status} />
                        </td>
                        <td
      className="py-3.5 px-4 text-right whitespace-nowrap"
      onClick={(e) => e.stopPropagation()}
    >
                          {confirmDeleteId === p.id ? <div className="inline-flex items-center gap-1.5">
                              <button
        type="button"
        onClick={() => {
          onDeleteProduct(p.id);
          setConfirmDeleteId(null);
        }}
        className="px-2.5 py-1 rounded bg-light-error text-light-on-error font-label text-label-sm hover:opacity-90 cursor-pointer"
      >
                                Delete
                              </button>
                              <button
        type="button"
        onClick={() => setConfirmDeleteId(null)}
        className="px-2 py-1 rounded border border-light-outline-variant text-light-on-surface-variant font-label text-label-sm hover:bg-light-surface-container-low cursor-pointer"
      >
                                Cancel
                              </button>
                            </div> : <button
      type="button"
      onClick={() => setConfirmDeleteId(p.id)}
      aria-label={`Delete ${p.name}`}
      title={`Delete ${p.name}`}
      className="inline-flex items-center justify-center p-1.5 rounded text-light-on-surface-variant hover:text-light-error hover:bg-light-surface-container-low transition-colors cursor-pointer"
    >
                              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                                delete
                              </span>
                            </button>}
                        </td>
                      </tr>;
  })}
                </tbody>}
            </table>
          </div>

          {filteredProducts.length === 0 && <div className="py-12 px-6 text-center flex flex-col items-center gap-gutter-sm">
              <span
    className="material-symbols-outlined text-[32px] text-light-on-surface-variant"
    aria-hidden="true"
  >
                search_off
              </span>
              <p className="font-body text-body-md text-light-on-surface-variant">
                {searchQuery.trim() ? `No products match "${searchQuery}". Clear filters to see all ${products.length} products.` : `No products in ${activeCategory}. Clear filters to see all ${products.length} products.`}
              </p>
              <button
    type="button"
    onClick={clearFilters}
    className="mt-1 px-3 py-1.5 rounded bg-light-surface-container-low text-light-primary hover:bg-light-surface-container transition-colors duration-state-change cursor-pointer"
  >
                <span className="font-label text-label-md">Clear filters</span>
              </button>
            </div>}
        </div>
      </section>
    </div>;
};
