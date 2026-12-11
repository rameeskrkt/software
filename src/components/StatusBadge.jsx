export const StatusBadge = ({ status }) => {
  if (status === "Active" || status === "Paid") {
    return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-md whitespace-nowrap">
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          check_circle
        </span>
        {status}
      </span>;
  }
  if (status === "Low Stock") {
    return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-md whitespace-nowrap">
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          warning
        </span>
        Low Stock
      </span>;
  }
  if (status === "Pending") {
    return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-md whitespace-nowrap">
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          schedule
        </span>
        Pending
      </span>;
  }
  return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-light-surface-container-high text-light-on-surface-variant font-label text-label-md whitespace-nowrap">
      Draft
    </span>;
};
