export const PRODUCT_CATEGORIES = [
  "General",
  "Groceries",
  "Beverages",
  "Electronics",
  "Clothing",
  "Footwear",
  "Beauty & Care",
  "Home & Living",
  "Stationery",
  "Hardware",
  "Accessories"
];
export const INITIAL_PRODUCTS = [];
export const INITIAL_DRAFT_ITEMS = [];
export const INITIAL_INVOICES = [
  {
    id: "INV-2026-041",
    customer: "Juniper Home Boutique",
    phone: "+91 98470 45120",
    date: "Dec 11, 2026",
    time: "10:15 AM",
    due: "Dec 25, 2026",
    status: "Paid",
    items: [
      { sku: "FOL-CER-029", name: "Stoneware Pour-Over Set", price: 74, qty: 2 },
      { sku: "FOL-TEX-008", name: "Washed Linen Throw", price: 96, qty: 2 },
      { sku: "FOL-CER-014", name: "Speckled Ceramic Mug", price: 38, qty: 1 }
    ]
  },
  {
    id: "INV-2026-040",
    customer: "Kestrel Coffee Roasters",
    phone: "+91 94471 88210",
    date: "Dec 08, 2026",
    time: "02:40 PM",
    due: "Dec 22, 2026",
    status: "Pending",
    items: [
      { sku: "FOL-CER-014", name: "Speckled Ceramic Mug", price: 38, qty: 6 },
      { sku: "FOL-WOD-011", name: "White Oak Serving Tray", price: 64, qty: 2 }
    ]
  },
  {
    id: "INV-2026-039",
    customer: "Marrow Design Studio",
    phone: "+91 97450 33901",
    date: "Dec 03, 2026",
    time: "04:05 PM",
    due: "Dec 17, 2026",
    status: "Paid",
    items: [
      { sku: "FOL-LGT-003", name: "Brushed Brass Desk Lamp", price: 185, qty: 2 },
      { sku: "FOL-CER-041", name: "Matte Terracotta Vase", price: 52, qty: 3 }
    ]
  }
];
