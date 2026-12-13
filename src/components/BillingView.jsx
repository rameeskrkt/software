import { useEffect, useMemo, useRef, useState } from "react";
import { calcInvoiceTotals, downloadInvoiceDocument, printInvoiceDocument } from "../utils/export";
import { ProductThumbnail } from "./ProductThumbnail";
import { StatusBadge } from "./StatusBadge";

const formatInr = (value) =>
  Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

const formatPickerLabel = (p) => (p ? `${p.name} — ₹${formatInr(p.retail)}` : "");
export const BillingView = ({
  products,
  invoices,
  draftItems,
  onChangeDraftItems,
  onGenerateInvoice,
  onUpdateInvoice,
  onDeleteInvoice,
  onToggleInvoiceStatus,
  selectedInvoiceId,
  onSelectInvoice,
  onShowToast,
  customerInputRef,
  brandName,
  brandIcon = "inventory_2",
  brandLogo = "",
  brandLogoBg = "#A04533",
  gstSettings,
  onUpdateGstSettings
}) => {
  const gstRate = Number.isFinite(Number(gstSettings?.gstRate)) ? Number(gstSettings.gstRate) : 8;
  const gstNumber = (gstSettings?.gstNumber || "").trim();
  const halfRateLabel = (gstRate / 2) % 1 === 0 ? (gstRate / 2).toFixed(0) : (gstRate / 2).toFixed(1);
  const [gstNumberInput, setGstNumberInput] = useState(gstSettings?.gstNumber || "");
  const [gstRateInput, setGstRateInput] = useState(String(gstRate));
  useEffect(() => {
    setGstNumberInput(gstSettings?.gstNumber || "");
    setGstRateInput(String(Number.isFinite(Number(gstSettings?.gstRate)) ? Number(gstSettings.gstRate) : 8));
  }, [gstSettings]);
  const [customer, setCustomer] = useState("");
  const [phone, setPhone] = useState("");
  const [discountInput, setDiscountInput] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const [productMenuOpen, setProductMenuOpen] = useState(false);
  const [activePickerIndex, setActivePickerIndex] = useState(0);
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [editingInvoiceId, setEditingInvoiceId] = useState(null);
  const [confirmDeleteInvoiceId, setConfirmDeleteInvoiceId] = useState(null);
  const productPickerRef = useRef(null);
  const productSearchInputRef = useRef(null);
  const [qtyInput, setQtyInput] = useState("2");
  useEffect(() => {
    if (selectedProductId && !products.some((p) => p.id === selectedProductId)) {
      setSelectedProductId("");
      setProductQuery("");
    }
  }, [products, selectedProductId]);
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (productPickerRef.current && !productPickerRef.current.contains(e.target)) {
        setProductMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);
  const filteredPickerProducts = useMemo(() => {
    const selectedProduct = products.find((p) => p.id === selectedProductId);
    const selectedLabel = formatPickerLabel(selectedProduct);
    const q = productQuery.trim().toLowerCase();
    if (!q || productQuery === selectedLabel) return products;
    return products.filter(
      (p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)
    );
  }, [products, productQuery, selectedProductId]);
  useEffect(() => {
    setActivePickerIndex(0);
  }, [productQuery, productMenuOpen]);
  const nextInvoiceId = useMemo(() => {
    const nums = invoices.map((inv) => {
      const match = inv.id.match(/(\d+)$/);
      return match ? parseInt(match[1], 10) : 0;
    }).filter((n) => !Number.isNaN(n));
    const maxNum = nums.length > 0 ? Math.max(...nums) : 41;
    return `INV-2026-${String(maxNum + 1).padStart(3, "0")}`;
  }, [invoices]);
  const parsedDiscount = Math.max(0, Math.min(100, parseFloat(discountInput) || 0));
  const draftTotals = useMemo(() => calcInvoiceTotals(draftItems, gstRate, parsedDiscount), [draftItems, gstRate, parsedDiscount]);
  const salesSummary = useMemo(() => {
    const todayStr = (/* @__PURE__ */ new Date()).toLocaleDateString("en-US", {
      month: "short",
      day: "2-digit",
      year: "numeric"
    });
    let totalSales = 0;
    let todaySales = 0;
    let pendingAmount = 0;
    let pendingCount = 0;
    for (const inv of invoices) {
      const { total } = calcInvoiceTotals(inv.items, gstRate, inv.discountPct || 0);
      totalSales += total;
      if (inv.date === todayStr) todaySales += total;
      if (inv.status === "Pending") {
        pendingAmount += total;
        pendingCount += 1;
      }
    }
    return { totalSales, todaySales, pendingAmount, pendingCount };
  }, [invoices, gstRate]);
  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter(
      (inv) =>
        inv.customer.toLowerCase().includes(q) ||
        inv.id.toLowerCase().includes(q) ||
        (inv.phone || inv.email || "").toLowerCase().includes(q)
    );
  }, [invoices, invoiceSearch]);
  const lastEditedInvoiceId = useMemo(() => {
    let latestId = null;
    let latestTs = 0;
    for (const inv of invoices) {
      if (inv.editedAt && inv.editedAt > latestTs) {
        latestTs = inv.editedAt;
        latestId = inv.id;
      }
    }
    return latestId;
  }, [invoices]);
  const selectedInvoice = useMemo(
    () => invoices.find((inv) => inv.id === selectedInvoiceId) || invoices[0] || null,
    [invoices, selectedInvoiceId]
  );
  const previewTotals = useMemo(
    () => selectedInvoice ? calcInvoiceTotals(selectedInvoice.items, gstRate, selectedInvoice.discountPct || 0) : { subtotal: 0, discountPct: 0, discountAmount: 0, tax: 0, total: 0 },
    [selectedInvoice, gstRate]
  );
  const handleAddLine = () => {
    const product = products.find((p) => p.id === selectedProductId);
    if (!product) {
      setProductMenuOpen(true);
      productSearchInputRef.current?.focus();
      onShowToast?.("Select a product from the list first");
      return;
    }
    const qty = Math.max(1, parseInt(qtyInput, 10) || 1);
    const isSameProduct = (item) =>
      item.productId ? item.productId === product.id : item.sku === product.sku && item.name === product.name;
    const existing = draftItems.find(isSameProduct);
    if (existing) {
      onChangeDraftItems(
        draftItems.map(
          (item) => isSameProduct(item) ? { ...item, productId: product.id, qty: item.qty + qty, price: product.retail, name: product.name } : item
        )
      );
    } else {
      onChangeDraftItems([
        ...draftItems,
        { productId: product.id, sku: product.sku, name: product.name, price: product.retail, qty }
      ]);
    }
    setSelectedProductId("");
    setProductQuery("");
    setProductMenuOpen(false);
  };
  const handleUpdateDraftQty = (idx, delta) => {
    const next = draftItems.map((item, i) => i === idx ? { ...item, qty: item.qty + delta } : item).filter((item) => item.qty > 0);
    onChangeDraftItems(next);
  };
  const handleRemoveDraftItem = (idx) => {
    onChangeDraftItems(draftItems.filter((_, i) => i !== idx));
  };
  const handleGenerate = () => {
    if (draftItems.length === 0) {
      onShowToast("Add at least one product to generate an invoice");
      return;
    }
    const finalCustomer = customer.trim() || "Walk-in Customer";
    const finalPhone = phone.trim() || "—";
    if (editingInvoiceId && onUpdateInvoice) {
      onUpdateInvoice(editingInvoiceId, finalCustomer, finalPhone, parsedDiscount, paymentMethod);
      setEditingInvoiceId(null);
      setCustomer("");
      setPhone("");
      setDiscountInput("0");
      setPaymentMethod("Cash");
      onChangeDraftItems([]);
    } else {
      onGenerateInvoice(finalCustomer, finalPhone, parsedDiscount, paymentMethod);
    }
  };
  const handleStartEditInvoice = (inv) => {
    setEditingInvoiceId(inv.id);
    setCustomer(inv.customer || "");
    setPhone(inv.phone && inv.phone !== "—" ? inv.phone : inv.email || "");
    setDiscountInput(String(inv.discountPct || 0));
    setPaymentMethod(inv.paymentMethod || "Cash");
    onChangeDraftItems(inv.items.map((i) => ({ ...i })));
    onSelectInvoice(inv.id);
    customerInputRef?.current?.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const handleCancelEditInvoice = () => {
    setEditingInvoiceId(null);
    setCustomer("");
    setPhone("");
    setDiscountInput("0");
    setPaymentMethod("Cash");
    onChangeDraftItems([]);
  };
  const effectiveReceiptBrand = brandName || (brandLogo ? "" : "Barkuva");
  const handlePrintInvoice = (inv) => {
    printInvoiceDocument(inv, effectiveReceiptBrand, gstSettings, brandLogo, brandLogoBg);
  };
  const handleDownloadInvoice = (inv) => {
    downloadInvoiceDocument(inv, effectiveReceiptBrand, gstSettings, brandLogo, brandLogoBg);
    onShowToast(`Downloaded ${inv.id}.html`);
  };
  const handleSaveGst = (e) => {
    e.preventDefault();
    const parsedRate = parseFloat(gstRateInput);
    const cleanRate = Number.isFinite(parsedRate) && parsedRate >= 0 && parsedRate <= 100 ? parsedRate : 0;
    onUpdateGstSettings?.({
      gstNumber: gstNumberInput.trim().toUpperCase(),
      gstRate: cleanRate
    });
  };
  return <div className="flex flex-col gap-gutter-lg">
      {
    /* Page Header */
  }
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            Billing &amp; Invoices
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Bill products from your catalog, generate customer invoices, and download ready-to-send bills.
          </p>
        </div>
      </section>

      {
    /* Sales Summary KPIs */
  }
      <section aria-label="Sales summary" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md items-stretch">
        <article className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1">
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">Total Sales</h2>
            <span className="material-symbols-outlined text-[18px] text-light-primary" aria-hidden="true">payments</span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              ₹{salesSummary.totalSales.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">{invoices.length} bills</span>
          </div>
        </article>
        <article className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1">
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">Today&apos;s Sales</h2>
            <span className="material-symbols-outlined text-[18px] text-light-secondary" aria-hidden="true">today</span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              ₹{salesSummary.todaySales.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">billed today</span>
          </div>
        </article>
        <article className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-1">
          <header className="flex items-center justify-between">
            <h2 className="font-label text-label-md text-light-on-surface-variant">Pending Amount</h2>
            <span className="material-symbols-outlined text-[18px] text-warning" aria-hidden="true">schedule</span>
          </header>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
            <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">
              ₹{salesSummary.pendingAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <span className="font-body text-body-sm text-light-on-surface-variant">{salesSummary.pendingCount} pending</span>
          </div>
        </article>
      </section>

      {
    /* Main 12-Col Grid */
  }
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
        {
    /* Left Column: Product Billing Builder & Recent Invoices */
  }
        <div className="lg:col-span-7 flex flex-col gap-gutter-lg">
          {
    /* Product Billing Builder Card */
  }
          <section
    aria-label="Create product bill"
    className="p-6 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-5"
  >
            <header className="flex items-center justify-between border-b border-light-outline-variant pb-4 gap-4">
              <div>
                <h2 className="font-headline text-title-lg text-light-on-surface">
                  Create Product Bill
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant mt-0.5">
                  Select catalog items and quantities to build a new invoice.
                </p>
              </div>
              <span className="font-mono text-mono-sm px-2.5 py-1 rounded bg-light-surface-container-low text-light-on-surface-variant whitespace-nowrap shrink-0">
                {nextInvoiceId}
              </span>
            </header>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-light-on-surface">
                  Customer or studio name
                </span>
                <input
    ref={customerInputRef}
    type="text"
    value={customer}
    onChange={(e) => setCustomer(e.target.value)}
    placeholder="Enter customer name"
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface placeholder:text-light-on-surface-variant border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-light-on-surface">
                  Customer phone
                </span>
                <input
    type="tel"
    value={phone}
    onChange={(e) => setPhone(e.target.value)}
    placeholder="Enter phone number"
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface placeholder:text-light-on-surface-variant border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-light-on-surface">
                  Discount (%)
                </span>
                <input
    type="number"
    min="0"
    max="100"
    step="0.5"
    value={discountInput}
    onChange={(e) => setDiscountInput(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface tabular-nums border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-light-on-surface">
                  Payment method
                </span>
                <select
    value={paymentMethod}
    onChange={(e) => setPaymentMethod(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Card">Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </label>
            </div>

            {
    /* Add Line Item Row */
  }
            <div className="p-4 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col sm:flex-row sm:items-end gap-gutter-sm">
              <div ref={productPickerRef} className="relative flex-1 flex flex-col gap-1.5 min-w-0">
                <label htmlFor="billing-product-search" className="font-label text-label-md text-light-on-surface">
                  Add catalog product
                </label>
                <div className="relative">
                  <span
    className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
    aria-hidden="true"
  >
                    search
                  </span>
                  <input
    ref={productSearchInputRef}
    id="billing-product-search"
    type="text"
    value={productQuery}
    onFocus={() => setProductMenuOpen(true)}
    onChange={(e) => {
      setProductQuery(e.target.value);
      setSelectedProductId("");
      setProductMenuOpen(true);
    }}
    onKeyDown={(e) => {
      if (e.key === "Escape") {
        setProductMenuOpen(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setProductMenuOpen(true);
        setActivePickerIndex((idx) =>
          filteredPickerProducts.length > 0 ? Math.min(idx + 1, filteredPickerProducts.length - 1) : 0
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActivePickerIndex((idx) => Math.max(idx - 1, 0));
      } else if (e.key === "Enter" && filteredPickerProducts.length > 0) {
        e.preventDefault();
        const pick = filteredPickerProducts[activePickerIndex] || filteredPickerProducts[0];
        setSelectedProductId(pick.id);
        setProductQuery(formatPickerLabel(pick));
        setProductMenuOpen(false);
      }
    }}
    placeholder="Search product by name, SKU or category..."
    autoComplete="off"
    className="w-full pl-9 pr-9 py-2 rounded-md bg-light-surface-container-lowest text-light-on-surface placeholder:text-light-on-surface-variant border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 transition-all"
  />
                  {productQuery && <button
    type="button"
    onClick={() => {
      setProductQuery("");
      setSelectedProductId("");
      setProductMenuOpen(true);
      productSearchInputRef.current?.focus();
    }}
    aria-label="Clear product search"
    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors cursor-pointer"
  >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        close
                      </span>
                    </button>}
                </div>

                {productMenuOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant shadow-xl overflow-hidden">
                    <div className="px-3 py-1.5 border-b border-light-outline-variant/60 bg-light-surface-container-low/70 flex items-center justify-between gap-2 text-[11px] font-label text-light-on-surface-variant">
                      <span className="tabular-nums">
                        {filteredPickerProducts.length}{" "}
                        {filteredPickerProducts.length === 1 ? "product found" : "products"}
                      </span>
                      <span className="hidden sm:inline">↑↓ Navigate · Enter to select</span>
                    </div>

                    <div className="max-h-72 overflow-y-auto thin-scrollbar p-1.5 space-y-1">
                      {filteredPickerProducts.length === 0 ? (
                        <div className="px-4 py-6 text-center space-y-2">
                          <span
                            className="material-symbols-outlined text-[24px] text-light-on-surface-variant/70 block mx-auto"
                            aria-hidden="true"
                          >
                            search_off
                          </span>
                          <p className="font-body text-body-sm text-light-on-surface-variant">
                            No matching products found.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setProductQuery("");
                              productSearchInputRef.current?.focus();
                            }}
                            className="font-label text-label-sm text-light-primary hover:underline cursor-pointer"
                          >
                            Show all products
                          </button>
                        </div>
                      ) : (
                        filteredPickerProducts.map((p, idx) => {
                          const isSelected = p.id === selectedProductId;
                          const isHighlighted = idx === activePickerIndex;
                          const stockTone =
                            p.stock <= 0
                              ? "bg-light-error-container text-on-error-container"
                              : p.stock <= 10
                                ? "bg-warning-container text-on-warning-container"
                                : "bg-success-container text-on-success-container";
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onMouseEnter={() => setActivePickerIndex(idx)}
                              onClick={() => {
                                setSelectedProductId(p.id);
                                setProductQuery(formatPickerLabel(p));
                                setProductMenuOpen(false);
                              }}
                              className={`w-full px-2.5 py-2 rounded-md text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                                isSelected
                                  ? "bg-light-primary/10 ring-1 ring-light-primary/30"
                                  : isHighlighted
                                    ? "bg-light-surface-container-low"
                                    : "hover:bg-light-surface-container-low/80"
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <ProductThumbnail
                                  src={p.image}
                                  alt={p.name}
                                  category={p.category}
                                  sizeClass="w-9 h-9"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`font-headline text-[13.5px] font-semibold truncate ${
                                        isSelected ? "text-light-primary" : "text-light-on-surface"
                                      }`}
                                    >
                                      {p.name}
                                    </span>
                                    {isSelected && (
                                      <span
                                        className="material-symbols-outlined text-[15px] text-light-primary shrink-0"
                                        aria-hidden="true"
                                      >
                                        check_circle
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                                    <span className="font-mono px-1.5 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant/60 text-light-on-surface-variant">
                                      {p.sku}
                                    </span>
                                    <span className="font-body text-light-on-surface-variant">
                                      {p.category}
                                    </span>
                                    <span className={`font-label px-1.5 py-0.5 rounded-full tabular-nums ${stockTone}`}>
                                      {p.stock <= 0 ? "Out of stock" : `Stock: ${p.stock}`}
                                    </span>
                                  </div>
                                </div>
                              </div>
                              <div className="shrink-0 text-right">
                                <span
                                  className={`font-headline text-[13.5px] font-bold tabular-nums ${
                                    isSelected ? "text-light-primary" : "text-light-on-surface"
                                  }`}
                                >
                                  ₹{formatInr(p.retail)}
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              <label className="w-full sm:w-24 flex flex-col gap-1.5">
                <span className="font-label text-label-md text-light-on-surface">Qty</span>
                <input
    type="number"
    min="1"
    value={qtyInput}
    onChange={(e) => setQtyInput(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface tabular-nums border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
              </label>

              <button
    type="button"
    onClick={handleAddLine}
    disabled={products.length === 0}
    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded bg-light-surface-container-lowest text-light-primary border border-light-primary hover:bg-light-primary hover:text-light-on-primary transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
  >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add_shopping_cart
                </span>
                <span className="font-label text-label-lg">Add Item</span>
              </button>
            </div>

            {
    /* Draft Bill Line Items */
  }
            <div className="border border-light-outline-variant rounded overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                    <th scope="col" className="py-2.5 px-4">
                      <span className="font-label text-label-md text-light-on-surface-variant">
                        Product
                      </span>
                    </th>
                    <th scope="col" className="py-2.5 px-4 text-right">
                      <span className="font-label text-label-md text-light-on-surface-variant">
                        Qty
                      </span>
                    </th>
                    <th scope="col" className="py-2.5 px-4 text-right">
                      <span className="font-label text-label-md text-light-on-surface-variant">
                        Amount
                      </span>
                    </th>
                    <th scope="col" className="py-2.5 px-3 text-right">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant">
                  {draftItems.length === 0 ? <tr>
                      <td colSpan={4} className="py-6 px-4 text-center">
                        <span className="font-body text-body-sm text-light-on-surface-variant">
                          No line items in draft bill. Add a catalog product above.
                        </span>
                      </td>
                    </tr> : draftItems.map((item, idx) => <tr key={`${item.sku}-${idx}`}>
                        <td className="py-2.5 px-4">
                          <div className="flex flex-col">
                            <span className="font-label text-label-lg text-light-on-surface">
                              {item.name}
                            </span>
                            <span className="font-mono text-mono-sm text-light-on-surface-variant">
                              {item.sku} · ₹{item.price.toFixed(2)}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <button
    type="button"
    aria-label={`Decrease quantity of ${item.name}`}
    onClick={() => handleUpdateDraftQty(idx, -1)}
    className="w-6 h-6 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low inline-flex items-center justify-center cursor-pointer"
  >
                              -
                            </button>
                            <span className="font-body text-body-md text-light-on-surface w-6 text-center">
                              {item.qty}
                            </span>
                            <button
    type="button"
    aria-label={`Increase quantity of ${item.name}`}
    onClick={() => handleUpdateDraftQty(idx, 1)}
    className="w-6 h-6 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low inline-flex items-center justify-center cursor-pointer"
  >
                              +
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          <span className="font-label text-label-lg text-light-on-surface">
                            ₹{(item.price * item.qty).toFixed(2)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
    type="button"
    onClick={() => handleRemoveDraftItem(idx)}
    aria-label={`Remove ${item.name}`}
    className="inline-flex items-center justify-center w-7 h-7 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-error transition-colors cursor-pointer"
  >
                            <span className="material-symbols-outlined text-[16px]">delete</span>
                          </button>
                        </td>
                      </tr>)}
                </tbody>
              </table>
            </div>

            <footer className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md pt-2">
              <div className="flex items-baseline gap-2">
                <span className="font-body text-body-md text-light-on-surface-variant">
                  Bill total (incl. {gstRate}% GST):
                </span>
                <span className="font-headline text-title-lg text-light-on-surface tabular-nums">
                  ₹{draftTotals.total.toFixed(2)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {editingInvoiceId && <button
    type="button"
    onClick={handleCancelEditInvoice}
    className="px-4 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container-low font-label text-label-lg cursor-pointer"
  >
                    Cancel Edit
                  </button>}
                <button
    type="button"
    onClick={handleGenerate}
    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
  >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {editingInvoiceId ? "save" : "receipt_long"}
                  </span>
                  <span className="font-label text-label-lg">
                    {editingInvoiceId ? `Save ${editingInvoiceId}` : "Generate Invoice"}
                  </span>
                </button>
              </div>
            </footer>
          </section>

          {
    /* Recent Invoices Table */
  }
          <section aria-label="Recent invoices" className="flex flex-col gap-gutter-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm">
              <h2 className="font-headline text-title-lg text-light-on-surface">Recent Invoices</h2>
              <div className="relative w-full sm:w-72">
                <span
    className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
    aria-hidden="true"
  >
                  search
                </span>
                <input
    type="search"
    value={invoiceSearch}
    onChange={(e) => setInvoiceSearch(e.target.value)}
    placeholder="Search customer, phone, or ID..."
    aria-label="Search recent invoices"
    className="w-full pl-9 pr-3 py-1.5 rounded bg-light-surface-container-lowest text-light-on-surface placeholder:text-light-on-surface-variant border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
              </div>
            </div>

            <div className="w-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                      <th scope="col" className="py-3 px-4">
                        <span className="font-label text-label-md text-light-on-surface-variant">
                          Invoice
                        </span>
                      </th>
                      <th scope="col" className="py-3 px-4">
                        <span className="font-label text-label-md text-light-on-surface-variant">
                          Customer
                        </span>
                      </th>
                      <th scope="col" className="py-3 px-4 text-right">
                        <span className="font-label text-label-md text-light-on-surface-variant">
                          Total
                        </span>
                      </th>
                      <th scope="col" className="py-3 px-4">
                        <span className="font-label text-label-md text-light-on-surface-variant">
                          Status
                        </span>
                      </th>
                      <th scope="col" className="py-3 px-4 text-right">
                        <span className="font-label text-label-md text-light-on-surface-variant">
                          Actions
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant">
                    {filteredInvoices.length === 0 ? <tr>
                        <td colSpan={5} className="py-8 px-4 text-center text-body-md text-light-on-surface-variant">
                          No invoices match "{invoiceSearch}".{" "}
                          <button
      type="button"
      onClick={() => setInvoiceSearch("")}
      className="text-light-primary font-label hover:underline cursor-pointer"
    >
                            Clear search
                          </button>
                        </td>
                      </tr> : filteredInvoices.map((inv) => {
    const { total } = calcInvoiceTotals(inv.items, gstRate, inv.discountPct || 0);
    const isSelected = inv.id === selectedInvoice?.id;
    return <tr
      key={inv.id}
      tabIndex={0}
      aria-selected={isSelected}
      onClick={() => onSelectInvoice(inv.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelectInvoice(inv.id);
        }
      }}
      className={`cursor-pointer transition-colors duration-state-change focus-visible:outline-none ${isSelected ? "bg-light-surface-container-low" : "hover:bg-light-surface-container-low"}`}
    >
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="flex flex-col">
                              <span className="font-mono text-mono-sm text-light-on-surface">
                                {inv.id}
                              </span>
                              <span className="font-body text-body-sm text-light-on-surface-variant">
                                {inv.date}{inv.time ? ` · ${inv.time}` : ""}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-label text-label-lg text-light-on-surface">
                                {inv.customer}
                              </span>
                              {inv.id === lastEditedInvoiceId && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-light-secondary-container/40 text-light-on-secondary-container font-label text-label-sm whitespace-nowrap">
                                  <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                                    history
                                  </span>
                                  Last Edited{inv.editedTime ? ` · ${inv.editedTime}` : ""}
                                </span>}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                            <span className="font-label text-label-lg text-light-on-surface">
                              ₹{total.toFixed(2)}
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <StatusBadge status={inv.status} />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {confirmDeleteInvoiceId === inv.id ? <div className="inline-flex items-center gap-1.5">
                                <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (editingInvoiceId === inv.id) {
            handleCancelEditInvoice();
          }
          onDeleteInvoice(inv.id);
          setConfirmDeleteInvoiceId(null);
        }}
        className="px-2.5 py-1 rounded bg-light-error text-light-on-error font-label text-label-sm hover:opacity-90 cursor-pointer"
      >
                                  Delete
                                </button>
                                <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setConfirmDeleteInvoiceId(null);
        }}
        className="px-2 py-1 rounded border border-light-outline-variant text-light-on-surface-variant font-label text-label-sm hover:bg-light-surface-container-low cursor-pointer"
      >
                                  Cancel
                                </button>
                              </div> : <div className="inline-flex items-center gap-1">
                                <button
        type="button"
        aria-label={`Edit ${inv.id}`}
        title={`Edit ${inv.id}`}
        onClick={(e) => {
          e.stopPropagation();
          handleStartEditInvoice(inv);
        }}
        className="inline-flex items-center justify-center w-8 h-8 rounded text-light-on-surface-variant hover:text-light-primary hover:bg-light-surface-container transition-colors cursor-pointer"
      >
                                  <span className="material-symbols-outlined text-[18px]">edit</span>
                                </button>
                                <button
        type="button"
        aria-label={`Download ${inv.id}`}
        title={`Download ${inv.id}`}
        onClick={(e) => {
          e.stopPropagation();
          handleDownloadInvoice(inv);
        }}
        className="inline-flex items-center justify-center w-8 h-8 rounded text-light-primary hover:bg-light-surface-container transition-colors cursor-pointer"
      >
                                  <span className="material-symbols-outlined text-[18px]">download</span>
                                </button>
                                <button
        type="button"
        aria-label={`Delete ${inv.id}`}
        title={`Delete ${inv.id}`}
        onClick={(e) => {
          e.stopPropagation();
          setConfirmDeleteInvoiceId(inv.id);
        }}
        className="inline-flex items-center justify-center w-8 h-8 rounded text-light-on-surface-variant hover:text-light-error hover:bg-light-surface-container transition-colors cursor-pointer"
      >
                                  <span className="material-symbols-outlined text-[18px]">delete</span>
                                </button>
                              </div>}
                          </td>
                        </tr>;
  })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>

        {
    /* Right Column: Live Invoice Preview & Download */
  }
        {selectedInvoice && <div className="lg:col-span-5 lg:sticky lg:top-24 flex flex-col gap-gutter-md">
          <aside
    aria-label="Invoice preview"
    className="p-6 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-4"
  >
            <div className="relative flex items-center justify-center min-h-[36px]">
              <div className="text-center px-14 sm:px-20 flex flex-col items-center">
                <div className="inline-flex flex-wrap items-center justify-center gap-2">
                  {brandLogo ? (
                    <span
                      style={
                        brandLogoBg && brandLogoBg !== "transparent"
                          ? { backgroundColor: brandLogoBg }
                          : undefined
                      }
                      className={`inline-flex items-center justify-center rounded-md shrink-0 ${
                        brandLogoBg === "transparent" ? "px-0.5 py-0.5" : "px-2.5 py-1"
                      }`}
                    >
                      <img
                        src={brandLogo}
                        alt={brandName || "Company logo"}
                        className="h-8 sm:h-9 w-auto max-w-[140px] object-contain"
                      />
                    </span>
                  ) : (
                    <span className="w-8 h-8 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        {brandIcon}
                      </span>
                    </span>
                  )}
                  {(brandName || !brandLogo) && (
                    <p className="font-headline text-title-md sm:text-title-lg text-light-on-surface">
                      {brandName || "Barkuva"}
                    </p>
                  )}
                </div>
                {gstNumber && <p className="font-mono text-mono-sm text-light-on-surface-variant mt-1">
                    GST# {gstNumber}
                  </p>}
              </div>
              <div className="absolute right-0 top-0">
                <StatusBadge status={selectedInvoice.status} />
              </div>
            </div>

            <h2 className="text-center font-headline text-title-md text-light-on-surface underline underline-offset-4">
              Retail Invoice
            </h2>

            <div className="text-body-sm flex flex-col gap-1">
              <div className="flex gap-3">
                <span className="w-16 text-light-on-surface-variant shrink-0">Bill#</span>
                <span className="font-mono text-light-on-surface font-medium">{selectedInvoice.id}</span>
              </div>
              <div className="flex gap-3">
                <span className="w-16 text-light-on-surface-variant shrink-0">Customer</span>
                <span className="text-light-on-surface">{selectedInvoice.customer}</span>
              </div>
              <div className="flex gap-3">
                <span className="w-16 text-light-on-surface-variant shrink-0">Phone</span>
                <span className="text-light-on-surface">
                  {selectedInvoice.phone || selectedInvoice.email || "—"}
                </span>
              </div>
              <div className="flex gap-3">
                <span className="w-16 text-light-on-surface-variant shrink-0">Date</span>
                <span className="text-light-on-surface">
                  {selectedInvoice.date}{selectedInvoice.time ? ` ${selectedInvoice.time}` : ""}
                </span>
              </div>
              {selectedInvoice.paymentMethod && <div className="flex gap-3">
                  <span className="w-16 text-light-on-surface-variant shrink-0">Payment</span>
                  <span className="text-light-on-surface">{selectedInvoice.paymentMethod}</span>
                </div>}
            </div>

            {
    /* Preview Line Items Table */
  }
            <div className="border-t border-b border-dashed border-light-outline-variant py-2 overflow-x-auto">
              <table className="w-full text-body-sm border-collapse">
                <thead>
                  <tr className="border-b border-dashed border-light-outline-variant text-light-on-surface-variant">
                    <th className="py-1.5 pr-2 text-left font-label">Item</th>
                    <th className="py-1.5 px-1.5 text-right font-label">Rate</th>
                    <th className="py-1.5 px-1.5 text-center font-label">Qty</th>
                    <th className="py-1.5 px-1.5 text-right font-label">Tax</th>
                    <th className="py-1.5 pl-1.5 text-right font-label">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedInvoice.items.map((item, idx) => {
    const lineAmount = item.price * item.qty;
    const lineTax = lineAmount * (gstRate / 100);
    return <tr key={`${item.sku}-${idx}`}>
                        <td className="py-1.5 pr-2 text-left text-light-on-surface">{item.name}</td>
                        <td className="py-1.5 px-1.5 text-right tabular-nums text-light-on-surface">{item.price.toFixed(2)}</td>
                        <td className="py-1.5 px-1.5 text-center tabular-nums text-light-on-surface">{item.qty}</td>
                        <td className="py-1.5 px-1.5 text-right tabular-nums text-light-on-surface">{lineTax.toFixed(2)}</td>
                        <td className="py-1.5 pl-1.5 text-right tabular-nums font-medium text-light-on-surface">{lineAmount.toFixed(2)}</td>
                      </tr>;
  })}
                </tbody>
              </table>
            </div>

            {
    /* Totals */
  }
            <div className="flex flex-col gap-1 text-body-sm">
              <div className="flex items-center justify-between">
                <span className="text-light-on-surface-variant">Sub Total</span>
                <span className="text-light-on-surface tabular-nums">
                  ₹{previewTotals.subtotal.toFixed(2)}
                </span>
              </div>
              {previewTotals.discountAmount > 0 && <div className="flex items-center justify-between">
                  <span className="text-light-on-surface-variant">
                    Discount ({previewTotals.discountPct}%)
                  </span>
                  <span className="text-light-on-surface tabular-nums">
                    -₹{previewTotals.discountAmount.toFixed(2)}
                  </span>
                </div>}
              <div className="flex items-center justify-between">
                <span className="text-light-on-surface-variant">CGST ({halfRateLabel}%)</span>
                <span className="text-light-on-surface tabular-nums">
                  ₹{(previewTotals.tax / 2).toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-light-on-surface-variant">SGST ({halfRateLabel}%)</span>
                <span className="text-light-on-surface tabular-nums">
                  ₹{(previewTotals.tax / 2).toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 my-1 border-t border-b border-dashed border-light-outline-variant">
                <span className="font-headline text-title-md text-light-on-surface font-bold">
                  TOTAL
                </span>
                <span className="font-headline text-headline-md text-light-primary tabular-nums font-bold">
                  ₹{previewTotals.total.toFixed(2)}
                </span>
              </div>
            </div>

            {
    /* Download & Status Actions */
  }
            <div className="flex flex-col sm:flex-row gap-gutter-sm pt-2">
              <button
    type="button"
    onClick={() => handleDownloadInvoice(selectedInvoice)}
    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change ease-state-change whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
  >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  download
                </span>
                <span className="font-label text-label-lg">Download</span>
              </button>

              <button
    type="button"
    onClick={() => handlePrintInvoice(selectedInvoice)}
    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container-low transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
  >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  print
                </span>
                <span className="font-label text-label-lg">Print</span>
              </button>

              <button
    type="button"
    onClick={() => onToggleInvoiceStatus(selectedInvoice.id)}
    className="inline-flex items-center justify-center px-4 py-2.5 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container-low transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
  >
                <span className="font-label text-label-lg">
                  {selectedInvoice.status === "Paid" ? "Mark Pending" : "Mark Paid"}
                </span>
              </button>
            </div>
          </aside>

          <form
    onSubmit={handleSaveGst}
    aria-label="GST settings"
    className="p-5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-3"
  >
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-title-md text-light-on-surface">GST Settings</h3>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                Applies to bills &amp; downloads
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm items-end">
              <label className="sm:col-span-2 flex flex-col gap-1">
                <span className="font-label text-label-md text-light-on-surface">GST Number</span>
                <input
    type="text"
    value={gstNumberInput}
    onChange={(e) => setGstNumberInput(e.target.value)}
    placeholder="e.g. 32AABCU9603R1ZM"
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface placeholder:text-light-on-surface-variant border border-light-outline-variant text-body-md font-mono focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-light-on-surface">GST %</span>
                <input
    type="number"
    min="0"
    max="100"
    step="0.5"
    value={gstRateInput}
    onChange={(e) => setGstRateInput(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface tabular-nums border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
              </label>
            </div>
            <div className="flex justify-end">
              <button
    type="submit"
    className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors font-label text-label-md cursor-pointer"
  >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">save</span>
                <span>Save GST</span>
              </button>
            </div>
          </form>
        </div>}
      </div>
    </div>;
};
