import { useMemo, useState } from "react";
import { ProductThumbnail } from "./ProductThumbnail";
import { StatusBadge } from "./StatusBadge";
export const InventoryView = ({
  products,
  onAdjustStock,
  onEditProduct,
  currencySymbol = "₹",
  lowStockThreshold = 10
}) => {
  const [filter, setFilter] = useState("All");
  const kpis = useMemo(() => {
    const totalUnits = products.reduce((sum, p) => sum + p.stock, 0);
    const totalCostValue = products.reduce((sum, p) => sum + p.stock * p.cost, 0);
    const restockCount = products.filter((p) => p.stock <= lowStockThreshold).length;
    return { totalUnits, totalCostValue, restockCount };
  }, [products, lowStockThreshold]);
  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (filter === "Healthy") return p.stock > lowStockThreshold;
      if (filter === "Low") return p.stock > 0 && p.stock <= lowStockThreshold;
      if (filter === "Out") return p.stock === 0;
      return true;
    });
  }, [products, filter, lowStockThreshold]);
  const filterChips = [
    { id: "All", label: "All Stock" },
    { id: "Healthy", label: "Healthy (11+)" },
    { id: "Low", label: "Low Stock (1\u201310)" },
    { id: "Out", label: "Out of Stock (0)" }
  ];
  return <div className="flex flex-col gap-gutter-lg">
      {
    /* Page Header */
  }
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Inventory Control
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Track warehouse quantities, studio cost valuation, and restock thresholds across SKUs.
          </p>
        </div>
      </section>

      {
    /* Summary Strip */
  }
      <section
    aria-label="Inventory summary"
    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-stretch"
  >
        <article className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1 h-full">
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">
              Units on Hand
            </h2>
            <span
    className="material-symbols-outlined text-[18px] text-light-primary"
    aria-hidden="true"
  >
              warehouse
            </span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              {kpis.totalUnits}
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              across {products.length} SKUs
            </span>
          </div>
        </article>

        <article className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1 h-full">
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">
              Studio Valuation
            </h2>
            <span
    className="material-symbols-outlined text-[18px] text-light-secondary"
    aria-hidden="true"
  >
              account_balance_wallet
            </span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              {currencySymbol}{kpis.totalCostValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              at studio unit cost
            </span>
          </div>
        </article>

        <article className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1 h-full">
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">
              Needs Restock
            </h2>
            <span
    className="material-symbols-outlined text-[18px] text-warning"
    aria-hidden="true"
  >
              production_quantity_limits
            </span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              {kpis.restockCount}
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              SKUs at or below 10 units
            </span>
          </div>
        </article>
      </section>

      {
    /* Filter Bar */
  }
      <section aria-label="Filter inventory" className="flex flex-wrap items-center gap-gutter-sm">
        {filterChips.map((chip) => {
    const isActive = filter === chip.id;
    return <button
      key={chip.id}
      type="button"
      aria-pressed={isActive}
      onClick={() => setFilter(chip.id)}
      className={`inline-flex items-center px-3 py-1.5 rounded-full transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${isActive ? "bg-light-primary text-light-on-primary" : "bg-light-surface-container-lowest text-light-on-surface-variant border border-light-outline-variant hover:bg-light-surface-container-low hover:text-light-on-surface"}`}
    >
              <span className="font-label text-label-md">{chip.label}</span>
            </button>;
  })}
      </section>

      {
    /* Inventory Table */
  }
      <section aria-label="Inventory stock table">
        {/* Mobile Stock Cards (< md) */}
        {filtered.length > 0 && (
          <div className="md:hidden space-y-3">
            {filtered.map((p) => {
              const value = p.stock * p.cost;
              return (
                <article
                  key={p.id}
                  className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onEditProduct(p)}
                      className="flex items-center gap-3 text-left min-w-0 cursor-pointer"
                    >
                      <ProductThumbnail src={p.image} alt={p.name} category={p.category} />
                      <div className="min-w-0">
                        <div className="font-label text-label-lg text-light-on-surface truncate">
                          {p.name}
                        </div>
                        <div className="font-mono text-mono-sm text-light-on-surface-variant truncate">
                          {p.sku} · {p.category}
                        </div>
                      </div>
                    </button>
                    <StatusBadge status={p.status} />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/60 text-body-sm">
                    <div>
                      <span className="text-light-on-surface-variant">On Hand: </span>
                      <strong className="font-label text-label-lg text-light-on-surface tabular-nums">{p.stock}</strong>
                    </div>
                    <div className="text-light-on-surface-variant tabular-nums">
                      Value: {currencySymbol}{value.toFixed(2)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      aria-label={`Remove 1 unit from ${p.name}`}
                      disabled={p.stock <= 0}
                      onClick={() => onAdjustStock(p.id, -1)}
                      className="flex-1 h-9 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container disabled:opacity-40 font-label text-label-md cursor-pointer"
                    >
                      -1
                    </button>
                    <button
                      type="button"
                      aria-label={`Add 1 unit to ${p.name}`}
                      onClick={() => onAdjustStock(p.id, 1)}
                      className="flex-1 h-9 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container font-label text-label-md cursor-pointer"
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      onClick={() => onAdjustStock(p.id, 10)}
                      className="flex-[1.6] h-9 px-3 rounded bg-light-surface-container-low text-light-primary border border-light-outline-variant hover:bg-light-primary hover:text-light-on-primary transition-colors font-label text-label-md cursor-pointer"
                    >
                      +10 Restock
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <div className={`${filtered.length > 0 ? "hidden md:block" : ""} w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                  <th scope="col" className="py-3 px-4">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      Product
                    </span>
                  </th>
                  <th scope="col" className="py-3 px-4">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      SKU
                    </span>
                  </th>
                  <th scope="col" className="py-3 px-4">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      Status
                    </span>
                  </th>
                  <th scope="col" className="py-3 px-4 text-right">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      On Hand
                    </span>
                  </th>
                  <th scope="col" className="py-3 px-4 text-right">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      Cost Value
                    </span>
                  </th>
                  <th scope="col" className="py-3 px-4 text-right">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      Quick Adjust
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant">
                {filtered.length === 0 ? <tr>
                    <td colSpan={6} className="py-12 px-6 text-center">
                      <p className="font-body text-body-md text-light-on-surface-variant">
                        No SKUs match this inventory filter.
                      </p>
                    </td>
                  </tr> : filtered.map((p) => {
    const value = p.stock * p.cost;
    return <tr
      key={p.id}
      className="hover:bg-light-surface-container-low transition-colors duration-state-change"
    >
                        <td className="py-3 px-4">
                          <button
      type="button"
      onClick={() => onEditProduct(p)}
      className="flex items-center gap-3 text-left cursor-pointer group"
    >
                            <ProductThumbnail
      src={p.image}
      alt={p.name}
      category={p.category}
    />
                            <div className="flex flex-col">
                              <span className="font-label text-label-lg text-light-on-surface group-hover:text-light-primary transition-colors">
                                {p.name}
                              </span>
                              <span className="font-body text-body-sm text-light-on-surface-variant">
                                {p.category}
                              </span>
                            </div>
                          </button>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-mono text-mono-sm text-light-on-surface-variant">
                            {p.sku}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <StatusBadge status={p.status} />
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                          <span className="font-label text-label-lg text-light-on-surface">
                            {p.stock}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                          <span className="font-body text-body-md text-light-on-surface-variant">
                            {currencySymbol}{value.toFixed(2)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
      type="button"
      aria-label={`Remove 1 unit from ${p.name}`}
      disabled={p.stock <= 0}
      onClick={() => onAdjustStock(p.id, -1)}
      className="w-8 h-8 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container transition-colors disabled:opacity-40 cursor-pointer"
    >
                              -1
                            </button>
                            <button
      type="button"
      aria-label={`Add 1 unit to ${p.name}`}
      onClick={() => onAdjustStock(p.id, 1)}
      className="w-8 h-8 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container transition-colors cursor-pointer"
    >
                              +1
                            </button>
                            <button
      type="button"
      onClick={() => onAdjustStock(p.id, 10)}
      className="px-2.5 h-8 rounded bg-light-surface-container-low text-light-primary border border-light-outline-variant hover:bg-light-primary hover:text-light-on-primary transition-colors font-label text-label-md cursor-pointer"
    >
                              +10 Restock
                            </button>
                          </div>
                        </td>
                      </tr>;
  })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>;
};
