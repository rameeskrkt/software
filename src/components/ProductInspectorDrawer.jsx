import { useEffect, useState } from "react";
import { PRODUCT_CATEGORIES } from "../data/seedData";
import { calcMargin } from "../utils/export";
import { ProductThumbnail } from "./ProductThumbnail";
export const ProductInspectorDrawer = ({
  isOpen,
  product,
  nextSku,
  onClose,
  onSave,
  onDelete
}) => {
  const [name, setName] = useState("");
  const [sku, setSku] = useState(nextSku || "FOL-NEW-001");
  const [category, setCategory] = useState("Ceramics");
  const [cost, setCost] = useState("20.00");
  const [retail, setRetail] = useState("55.00");
  const [stock, setStock] = useState("25");
  const [variants, setVariants] = useState("1");
  const [status, setStatus] = useState("Active");
  const [image, setImage] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    setConfirmDelete(false);
    if (product) {
      setName(product.name);
      setSku(product.sku);
      setCategory(product.category);
      setCost(product.cost.toFixed(2));
      setRetail(product.retail.toFixed(2));
      setStock(String(product.stock));
      setVariants(String(product.variants));
      setStatus(product.status);
      setImage(product.image);
    } else {
      setName("");
      setSku(nextSku || "FOL-NEW-001");
      setCategory("Ceramics");
      setCost("20.00");
      setRetail("55.00");
      setStock("25");
      setVariants("1");
      setStatus("Active");
      setImage("");
    }
  }, [isOpen, product, nextSku]);
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);
  if (!isOpen) return null;
  const parsedCost = parseFloat(cost) || 0;
  const parsedRetail = parseFloat(retail) || 0;
  const marginPct = calcMargin(parsedCost, parsedRetail);
  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;
    onSave(
      {
        name: trimmedName,
        sku: sku.trim().toUpperCase() || "FOL-NEW-001",
        category,
        cost: parsedCost,
        retail: parsedRetail,
        stock: Math.max(0, parseInt(stock, 10) || 0),
        variants: Math.max(1, parseInt(variants, 10) || 1),
        status,
        image: image.trim()
      },
      product ? product.id : null
    );
  };
  return <>
      <div
    onClick={onClose}
    aria-hidden="true"
    className="fixed inset-0 z-30 bg-light-scrim/30 transition-opacity duration-200"
  />
      <aside
    aria-label="Product Quick Inspector"
    className="fixed top-0 right-0 z-40 w-full max-w-md h-screen bg-light-surface-container-lowest border-l border-light-outline-variant shadow-xl flex flex-col"
  >
        <header className="px-6 py-4 border-b border-light-outline-variant flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <ProductThumbnail
    src={image}
    alt={name || "New product"}
    category={category}
    sizeClass="w-10 h-10"
  />
            <div className="min-w-0">
              <h2 className="font-headline text-title-lg text-light-on-surface truncate">
                {product ? "Edit Product" : "Add Product"}
              </h2>
              <p className="font-mono text-mono-sm text-light-on-surface-variant mt-0.5 truncate">
                {product ? product.sku : "New catalog entry"}
              </p>
            </div>
          </div>

          <button
    type="button"
    onClick={onClose}
    aria-label="Close panel"
    className="inline-flex items-center justify-center w-9 h-9 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors duration-state-change ease-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
  >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 p-6 flex flex-col gap-5 overflow-y-auto">
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface">Product name</span>
            <input
    type="text"
    required
    autoFocus
    value={name}
    onChange={(e) => setName(e.target.value)}
    placeholder="e.g. Speckled Ceramic Mug"
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface placeholder:text-light-on-surface-variant border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
          </label>

          <div className="grid grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">SKU</span>
              <input
    type="text"
    required
    value={sku}
    onChange={(e) => setSku(e.target.value)}
    placeholder="FOL-CER-014"
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface font-mono text-mono-sm border border-light-outline-variant focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">Collection</span>
              <select
    value={category}
    onChange={(e) => setCategory(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  >
                {PRODUCT_CATEGORIES.map((cat) => <option key={cat} value={cat}>
                    {cat}
                  </option>)}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">
                Studio cost ($)
              </span>
              <input
    type="number"
    step="0.01"
    min="0"
    required
    value={cost}
    onChange={(e) => setCost(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface tabular-nums border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">
                Retail price ($)
              </span>
              <input
    type="number"
    step="0.01"
    min="0"
    required
    value={retail}
    onChange={(e) => setRetail(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface tabular-nums border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
            </label>
          </div>

          <div className="p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-between">
            <span className="font-label text-label-md text-light-on-surface-variant">
              Calculated gross margin
            </span>
            <span className="font-headline text-title-md text-light-primary tabular-nums">
              {marginPct.toFixed(1)}%
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">Stock units</span>
              <input
    type="number"
    min="0"
    required
    value={stock}
    onChange={(e) => setStock(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface tabular-nums border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">Variants</span>
              <input
    type="number"
    min="1"
    required
    value={variants}
    onChange={(e) => setVariants(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface tabular-nums border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
            </label>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface">Catalog status</span>
            <select
    value={status}
    onChange={(e) => setStatus(e.target.value)}
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  >
              <option value="Active">Active</option>
              <option value="Low Stock">Low Stock</option>
              <option value="Draft">Draft</option>
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface">
              Image URL (optional)
            </span>
            <input
    type="url"
    value={image}
    onChange={(e) => setImage(e.target.value)}
    placeholder="https://..."
    className="w-full px-3 py-2 rounded bg-light-surface-container-lowest text-light-on-surface placeholder:text-light-on-surface-variant border border-light-outline-variant text-body-sm focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
  />
          </label>

          <div className="mt-auto pt-5 border-t border-light-outline-variant flex items-center justify-between gap-3">
            {product && onDelete ? confirmDelete ? <div className="flex items-center gap-2">
                  <button
    type="button"
    onClick={() => onDelete(product.id)}
    className="px-3 py-2 rounded bg-light-error text-light-on-error font-label text-label-md hover:opacity-90 transition-opacity cursor-pointer"
  >
                    Confirm Delete
                  </button>
                  <button
    type="button"
    onClick={() => setConfirmDelete(false)}
    className="px-2.5 py-2 rounded text-light-on-surface-variant hover:bg-light-surface-container-low font-label text-label-md cursor-pointer"
  >
                    Keep
                  </button>
                </div> : <button
    type="button"
    onClick={() => setConfirmDelete(true)}
    className="inline-flex items-center gap-1 px-3 py-2 rounded text-light-error hover:bg-light-error-container/40 font-label text-label-md transition-colors cursor-pointer"
  >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    delete
                  </span>
                  Delete
                </button> : <span />}

            <div className="flex items-center gap-3">
              <button
    type="button"
    onClick={onClose}
    className="px-4 py-2 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container-low transition-colors duration-state-change cursor-pointer"
  >
                <span className="font-label text-label-lg">Cancel</span>
              </button>

              <button
    type="submit"
    className="inline-flex items-center justify-center px-4 py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change ease-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
  >
                <span className="font-label text-label-lg">
                  {product ? "Save Changes" : "Add Product"}
                </span>
              </button>
            </div>
          </div>
        </form>
      </aside>
    </>;
};
