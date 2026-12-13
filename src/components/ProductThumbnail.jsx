import { useEffect, useState } from "react";
const CATEGORY_ICONS = {
  Ceramics: "coffee",
  Textiles: "texture",
  Lighting: "light",
  Woodwork: "carpenter"
};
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
          {CATEGORY_ICONS[category] || "inventory_2"}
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
