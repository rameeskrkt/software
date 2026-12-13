import { useMemo, useState } from "react";
import { calcMargin } from "../utils/export";
import { ProductThumbnail } from "./ProductThumbnail";
export const PricingView = ({
  products,
  onUpdatePrice,
  onApplyCollectionAdjustment,
  currencySymbol = "₹"
}) => {
  const [targetCollection, setTargetCollection] = useState("All");
  const [pctAdjustment, setPctAdjustment] = useState("5");
  const categoryOptions = useMemo(() => {
    const seen = new Set();
    for (const p of products) {
      const cat = String(p.category || "").trim();
      if (cat) seen.add(cat);
    }
    return [...seen];
  }, [products]);
  const kpis = useMemo(() => {
    const count = products.length || 1;
    const avgRetail = products.reduce((sum, p) => sum + p.retail, 0) / count;
    const avgMargin = products.reduce((sum, p) => sum + calcMargin(p.cost, p.retail), 0) / count;
    const potentialProfit = products.reduce(
      (sum, p) => sum + Math.max(0, p.retail - p.cost) * p.stock,
      0
    );
    return { avgRetail, avgMargin, potentialProfit };
  }, [products]);
  const handleBulkApply = (e) => {
    e.preventDefault();
    const pct = parseFloat(pctAdjustment);
    if (Number.isNaN(pct) || pct === 0) return;
    onApplyCollectionAdjustment(targetCollection, pct);
  };
  return <div className="flex flex-col gap-gutter-lg">
      {
    /* Page Header */
  }
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Pricing &amp; Margins
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Fine-tune unit costs, retail pricing, and category markups synced directly to billing.
          </p>
        </div>
      </section>

      {
    /* Summary Strip */
  }
      <section
    aria-label="Pricing summary"
    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-stretch"
  >
        <article className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1 h-full">
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">
              Average Retail Price
            </h2>
            <span
    className="material-symbols-outlined text-[18px] text-light-primary"
    aria-hidden="true"
  >
              sell
            </span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              {currencySymbol}{kpis.avgRetail.toFixed(2)}
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              per catalog item
            </span>
          </div>
        </article>

        <article className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1 h-full">
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">
              Average Gross Margin
            </h2>
            <span
    className="material-symbols-outlined text-[18px] text-light-secondary"
    aria-hidden="true"
  >
              percent
            </span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              {kpis.avgMargin.toFixed(1)}%
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              across active &amp; draft SKUs
            </span>
          </div>
        </article>

        <article className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1 h-full">
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">
              On-Hand Margin Pool
            </h2>
            <span
    className="material-symbols-outlined text-[18px] text-success"
    aria-hidden="true"
  >
              payments
            </span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              {currencySymbol}{kpis.potentialProfit.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              gross profit in current stock
            </span>
          </div>
        </article>
      </section>

      {
    /* Bulk Price Adjustment Bar */
  }
      <form
    onSubmit={handleBulkApply}
    className="p-4 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col lg:flex-row lg:items-end justify-between gap-gutter-md"
  >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:items-end gap-gutter-md flex-1">
          <label className="flex flex-col gap-1.5 lg:w-56">
            <span className="font-label text-label-md text-light-on-surface">
              Target category
            </span>
            <select
    value={targetCollection}
    onChange={(e) => setTargetCollection(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  >
              <option value="All">All Categories</option>
              {categoryOptions.map((cat) => <option key={cat} value={cat}>
                  {cat}
                </option>)}
            </select>
          </label>

          <label className="flex flex-col gap-1.5 lg:w-44">
            <span className="font-label text-label-md text-light-on-surface">
              Retail adjustment (%)
            </span>
            <input
    type="number"
    step="1"
    min="-50"
    max="100"
    value={pctAdjustment}
    onChange={(e) => setPctAdjustment(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface tabular-nums border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
          </label>
        </div>

        <button
    type="submit"
    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-light-surface-container-low text-light-primary border border-light-primary hover:bg-light-primary hover:text-light-on-primary transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer"
  >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            tune
          </span>
          <span className="font-label text-label-lg">Apply Retail Adjustment</span>
        </button>
      </form>

      {
    /* Pricing Matrix Table */
  }
      <section aria-label="Pricing matrix">
        {/* Mobile Pricing Cards (< md) */}
        <div className="md:hidden space-y-3">
          {products.map((p) => {
            const unitProfit = p.retail - p.cost;
            const margin = calcMargin(p.cost, p.retail);
            return (
              <article
                key={p.id}
                className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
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
                  <div className="text-right shrink-0">
                    <div className="font-label text-label-md text-light-secondary tabular-nums">
                      {margin.toFixed(1)}%
                    </div>
                    <div className="text-[11px] text-light-on-surface-variant tabular-nums">
                      +{currencySymbol}{unitProfit.toFixed(2)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-light-outline-variant/60">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-light-on-surface-variant">
                      Studio Cost ({currencySymbol})
                    </span>
                    <input
                      type="number"
                      step="0.50"
                      min="0"
                      aria-label={`Studio cost for ${p.name}`}
                      value={p.cost}
                      onChange={(e) => {
                        const val = Math.max(0, parseFloat(e.target.value) || 0);
                        onUpdatePrice(p.id, val, p.retail);
                      }}
                      className="w-full px-3 py-1.5 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md tabular-nums focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-light-on-surface-variant">
                      Retail Price ({currencySymbol})
                    </span>
                    <input
                      type="number"
                      step="0.50"
                      min="0"
                      aria-label={`Retail price for ${p.name}`}
                      value={p.retail}
                      onChange={(e) => {
                        const val = Math.max(0, parseFloat(e.target.value) || 0);
                        onUpdatePrice(p.id, p.cost, val);
                      }}
                      className="w-full px-3 py-1.5 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-lg tabular-nums focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                    />
                  </label>
                </div>
              </article>
            );
          })}
        </div>

        <div className="hidden md:block w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden">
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
                  <th scope="col" className="py-3 px-4 text-right">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      Studio Cost ($)
                    </span>
                  </th>
                  <th scope="col" className="py-3 px-4 text-right">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      Retail Price ($)
                    </span>
                  </th>
                  <th scope="col" className="py-3 px-4 text-right">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      Unit Profit
                    </span>
                  </th>
                  <th scope="col" className="py-3 px-4 text-right">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      Margin
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant">
                {products.map((p) => {
    const unitProfit = p.retail - p.cost;
    const margin = calcMargin(p.cost, p.retail);
    return <tr
      key={p.id}
      className="hover:bg-light-surface-container-low transition-colors duration-state-change"
    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <ProductThumbnail
      src={p.image}
      alt={p.name}
      category={p.category}
    />
                          <div className="flex flex-col">
                            <span className="font-label text-label-lg text-light-on-surface">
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
                      <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                        <input
      type="number"
      step="0.50"
      min="0"
      aria-label={`Studio cost for ${p.name}`}
      value={p.cost}
      onChange={(e) => {
        const val = Math.max(0, parseFloat(e.target.value) || 0);
        onUpdatePrice(p.id, val, p.retail);
      }}
      className="w-24 px-2.5 py-1.5 text-right rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md tabular-nums focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
    />
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                        <input
      type="number"
      step="0.50"
      min="0"
      aria-label={`Retail price for ${p.name}`}
      value={p.retail}
      onChange={(e) => {
        const val = Math.max(0, parseFloat(e.target.value) || 0);
        onUpdatePrice(p.id, p.cost, val);
      }}
      className="w-24 px-2.5 py-1.5 text-right rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label text-label-lg tabular-nums focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
    />
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                        <span className="font-body text-body-md text-light-on-surface">
                          {currencySymbol}{unitProfit.toFixed(2)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                        <span className="font-label text-label-lg text-light-secondary">
                          {margin.toFixed(1)}%
                        </span>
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
