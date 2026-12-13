export function calcMargin(cost, retail) {
  if (!retail || retail <= 0) return 0;
  return (retail - cost) / retail * 100;
}
export function calcInvoiceTotals(items, gstRate = 8, discountPct = 0) {
  const rate = Number.isFinite(Number(gstRate)) ? Number(gstRate) : 8;
  const disc = Number.isFinite(Number(discountPct)) ? Math.max(0, Math.min(100, Number(discountPct))) : 0;
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const discountAmount = subtotal * (disc / 100);
  const taxableSubtotal = Math.max(0, subtotal - discountAmount);
  const tax = taxableSubtotal * (rate / 100);
  const total = taxableSubtotal + tax;
  return { subtotal, discountPct: disc, discountAmount, tax, total };
}
function escapeCsvCell(value) {
  const str = String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
export function triggerFileDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
export function exportProductsCsv(products) {
  const header = ["SKU", "Product Name", "Collection", "Variants", "Studio Cost", "Retail Price", "Margin %", "Stock", "Status"];
  const rows = products.map((p) => [
    p.sku,
    p.name,
    p.category,
    p.variants,
    p.cost.toFixed(2),
    p.retail.toFixed(2),
    calcMargin(p.cost, p.retail).toFixed(1),
    p.stock,
    p.status
  ]);
  const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\n");
  triggerFileDownload("barkuva-product-catalog.csv", csv, "text/csv;charset=utf-8;");
}
export function exportInvoicesCsv(invoices) {
  const header = ["Invoice ID", "Date", "Due Date", "Customer", "Phone", "Items Count", "Subtotal", "Tax (8%)", "Total", "Status"];
  const rows = invoices.map((inv) => {
    const { subtotal, tax, total } = calcInvoiceTotals(inv.items);
    const qtyCount = inv.items.reduce((s, item) => s + item.qty, 0);
    return [
      inv.id,
      inv.date,
      inv.due,
      inv.customer,
      inv.phone || inv.email || "",
      qtyCount,
      subtotal.toFixed(2),
      tax.toFixed(2),
      total.toFixed(2),
      inv.status
    ];
  });
  const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\n");
  triggerFileDownload("barkuva-invoices.csv", csv, "text/csv;charset=utf-8;");
}
function buildInvoiceHtml(invoice, storeName = "Barkuva", gstSettings = { gstNumber: "", gstRate: 8 }, brandLogo = "", brandLogoBg = "#A04533") {
  const gstRate = Number.isFinite(Number(gstSettings?.gstRate)) ? Number(gstSettings.gstRate) : 8;
  const gstNumber = (gstSettings?.gstNumber || "").trim();
  const discountPct = Number.isFinite(Number(invoice.discountPct)) ? Number(invoice.discountPct) : 0;
  const { subtotal, discountAmount, tax, total } = calcInvoiceTotals(invoice.items, gstRate, discountPct);
  const itemsCount = Array.isArray(invoice.items) ? invoice.items.length : 0;
  const totalQty = Array.isArray(invoice.items)
    ? invoice.items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0)
    : 0;
  const cgst = tax / 2;
  const sgst = tax / 2;
  const halfRateLabel = (gstRate / 2) % 1 === 0 ? (gstRate / 2).toFixed(0) : (gstRate / 2).toFixed(1);
  const linesHtml = invoice.items.map((item) => {
    const lineAmount = item.price * item.qty;
    const lineTax = lineAmount * (1 - discountPct / 100) * (gstRate / 100);
    return `
        <tr>
          <td style="padding: 5px 4px 5px 0; text-align: left; vertical-align: top; word-break: break-word;">${escapeHtml(item.name)}</td>
          <td style="padding: 5px 4px; text-align: right; vertical-align: top; white-space: nowrap;">${item.price.toFixed(2)}</td>
          <td style="padding: 5px 4px; text-align: center; vertical-align: top; white-space: nowrap;">${item.qty}</td>
          <td style="padding: 5px 4px; text-align: right; vertical-align: top; white-space: nowrap;">${lineTax.toFixed(2)}</td>
          <td style="padding: 5px 0 5px 4px; text-align: right; vertical-align: top; white-space: nowrap;">${lineAmount.toFixed(2)}</td>
        </tr>
      `;
  }).join("");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(invoice.id)}${storeName ? ` — ${escapeHtml(storeName)}` : ""}</title>
  <style>
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    @media print {
      body { background: #fff !important; padding: 0 !important; }
      .receipt { box-shadow: none !important; border: none !important; }
    }
  </style>
</head>
<body style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f5f5f5; color: #111; margin: 0; padding: 24px;">
  <div class="receipt" style="max-width: 340px; margin: 0 auto; background: #ffffff; border: 1px solid #ddd; padding: 20px 18px; font-size: 12.5px; line-height: 1.45;">
    <div style="text-align: center; margin-bottom: 12px;">
      <div style="display: inline-flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; margin-bottom: 4px;">
        ${brandLogo ? `<span style="display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; ${brandLogoBg && brandLogoBg !== "transparent" ? `background-color: ${escapeHtml(brandLogoBg)}; padding: 4px 10px;` : "padding: 2px;"}"><img src="${brandLogo}" alt="${escapeHtml(storeName)}" style="height: 34px; width: auto; max-width: 140px; object-fit: contain; display: block;" /></span>` : ""}
        ${storeName ? `<span style="font-size: 17px; font-weight: 700; color: #111;">${escapeHtml(storeName)}</span>` : ""}
      </div>
      ${gstNumber ? `<div style="font-size: 11.5px; color: #333;">GST# ${escapeHtml(gstNumber)}</div>` : ""}
      <div style="font-size: 11.5px; color: #333;">Status: ${escapeHtml(invoice.status)}${invoice.paymentMethod ? ` · ${escapeHtml(invoice.paymentMethod)}` : ""}</div>
    </div>

    <div style="text-align: center; font-size: 14px; font-weight: 700; text-decoration: underline; margin: 10px 0 14px;">
      Retail Invoice
    </div>

    <table style="width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 12px;">
      <tr>
        <td style="padding: 2px 8px 2px 0; width: 68px; color: #333;">Bill#</td>
        <td style="padding: 2px 0; font-weight: 600;">${escapeHtml(invoice.id)}</td>
      </tr>
      <tr>
        <td style="padding: 2px 8px 2px 0; color: #333;">Customer</td>
        <td style="padding: 2px 0;">${escapeHtml(invoice.customer)}</td>
      </tr>
      <tr>
        <td style="padding: 2px 8px 2px 0; color: #333;">Phone</td>
        <td style="padding: 2px 0;">${escapeHtml(invoice.phone || invoice.email || "—")}</td>
      </tr>
      <tr>
        <td style="padding: 2px 8px 2px 0; color: #333;">Date</td>
        <td style="padding: 2px 0;">${escapeHtml(invoice.date)}${invoice.time ? ` ${escapeHtml(invoice.time)}` : ""}</td>
      </tr>
    </table>

    <div style="border-top: 1px dashed #444; margin: 8px 0;"></div>

    <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
      <thead>
        <tr style="border-bottom: 1px dashed #444;">
          <th style="text-align: left; padding: 5px 4px 5px 0; font-weight: 600;">Item</th>
          <th style="text-align: right; padding: 5px 4px; font-weight: 600;">Rate</th>
          <th style="text-align: center; padding: 5px 4px; font-weight: 600;">Qty</th>
          <th style="text-align: right; padding: 5px 4px; font-weight: 600;">Tax</th>
          <th style="text-align: right; padding: 5px 0 5px 4px; font-weight: 600;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${linesHtml}
      </tbody>
    </table>

    <div style="border-top: 1px dashed #444; margin: 10px 0 8px;"></div>

    <table style="width: 100%; border-collapse: collapse; font-size: 12.5px;">
      <tr>
        <td style="padding: 2px 0;">Sub Total</td>
        <td style="padding: 2px 0; text-align: right;">₹${subtotal.toFixed(2)}</td>
      </tr>
      ${discountAmount > 0 ? `<tr>
        <td style="padding: 2px 0;">Discount (${discountPct}%)</td>
        <td style="padding: 2px 0; text-align: right;">-₹${discountAmount.toFixed(2)}</td>
      </tr>` : ""}
      <tr>
        <td style="padding: 2px 0;">CGST (${halfRateLabel}%)</td>
        <td style="padding: 2px 0; text-align: right;">₹${cgst.toFixed(2)}</td>
      </tr>
      <tr>
        <td style="padding: 2px 0;">SGST (${halfRateLabel}%)</td>
        <td style="padding: 2px 0; text-align: right;">₹${sgst.toFixed(2)}</td>
      </tr>
    </table>

    <div style="border-top: 1px dashed #444; margin: 8px 0;"></div>

    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 15px; font-weight: 700; padding: 2px 0;">
      <span>TOTAL</span>
      <span>₹${total.toFixed(2)}</span>
    </div>

    <div style="border-top: 1px dashed #444; margin: 8px 0;"></div>

    <div style="text-align: left; font-size: 12px; color: #222; padding-top: 2px;">
      No of Items: ${itemsCount}, Total Quantity: ${totalQty}
    </div>
    <div style="text-align: center; font-size: 12px; color: #222; margin-top: 8px; font-weight: 600;">
      Thank you for your visit!
    </div>
    <div style="text-align: center; font-size: 10.5px; color: #666; margin-top: 6px;">
      Powered by Barkuva
    </div>
  </div>
</body>
</html>`;
}
export function downloadInvoiceDocument(invoice, storeName = "Barkuva", gstSettings = { gstNumber: "", gstRate: 8 }, brandLogo = "", brandLogoBg = "#A04533") {
  const html = buildInvoiceHtml(invoice, storeName, gstSettings, brandLogo, brandLogoBg);
  triggerFileDownload(`${invoice.id}.html`, html, "text/html;charset=utf-8;");
}
export function printInvoiceDocument(invoice, storeName = "Barkuva", gstSettings = { gstNumber: "", gstRate: 8 }, brandLogo = "", brandLogoBg = "#A04533") {
  const html = buildInvoiceHtml(invoice, storeName, gstSettings, brandLogo, brandLogoBg);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (iframe.parentNode) document.body.removeChild(iframe);
      }, 1000);
    }, 150);
  }
}
function escapeHtml(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
