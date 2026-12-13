import { useEffect, useState } from "react";
function getCategoryIcon(category) {
  const key = String(category || "").toLowerCase();
  if (key.includes("grocer") || key.includes("food") || key.includes("super")) return "shopping_basket";
  if (key.includes("beverag") || key.includes("drink") || key.includes("cafe") || key.includes("tea")) return "local_cafe";
  if (key.includes("electron") || key.includes("mobile") || key.includes("phone") || key.includes("tech")) return "devices";
  if (key.includes("cloth") || key.includes("garment") || key.includes("fashion") || key.includes("apparel")) return "checkroom";
  if (key.includes("foot") || key.includes("shoe")) return "steps";
  if (key.includes("beauty") || key.includes("cosmet") || key.includes("care") || key.includes("perfum")) return "spa";
  if (key.includes("station") || key.includes("book")) return "menu_book";
  if (key.includes("hardw") || key.includes("tool") || key.includes("auto")) return "build";
  if (key.includes("pharm") || key.includes("med") || key.includes("health")) return "medication";
  if (key.includes("ceram")) return "coffee";
  if (key.includes("textil")) return "texture";
  if (key.includes("light")) return "light";
  if (key.includes("wood")) return "carpenter";
  if (key.includes("access")) return "local_mall";
  return "inventory_2";
}
export const ProductThumbnail = ({
  src,
  alt,
  category,
  sizeClass = "w-11 h-11"
}) => {
  const [hasError, setHasError] = useState(false);
  useEffect(() => {
    setHasError(false);
  }, [src]);
  if (!src || hasError) {
    return <div
      aria-label={alt}
      className={`${sizeClass} rounded border border-light-outline-variant bg-light-surface-container-low text-light-primary flex items-center justify-center shrink-0`}
    >
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
          {getCategoryIcon(category)}
        </span>
      </div>;
  }
  return <img
    src={src}
    alt={alt}
    referrerPolicy="no-referrer"
    onError={() => setHasError(true)}
    className={`${sizeClass} rounded object-cover border border-light-outline-variant bg-light-surface-container-low shrink-0`}
  />;
};
