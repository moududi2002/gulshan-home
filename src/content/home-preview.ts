import type { PhotoSource } from "@/components/media/photo";
import type { ProductCardData } from "@/components/product/product-card";

/**
 * Sample content for the homepage design preview only.
 * Real categories, products, zones and settings come from the database in Phase 3–4.
 * Photos: add free-license images here (src, alt, credit) and they appear in the layout.
 */

export const PREVIEW_SETTINGS = {
  areas: ["Gulshan 1", "Gulshan 2", "Banani"],
  hours: "8 am – 10 pm",
  announcement: "Now delivering to Gulshan 1, Gulshan 2 and Banani, every day 8 am – 10 pm",
};

/** Unsplash photos chosen by the owner (Unsplash License, free for commercial use). */
function unsplash(id: string, alt: string, position?: string): PhotoSource {
  return {
    src: `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1600&q=80`,
    alt,
    credit: `Unsplash photo-${id}`,
    position,
  };
}

export const PHOTOS = {
  vegetables: unsplash(
    "1540420773420-3366772f4999",
    "A bowl of fresh vegetables and leafy greens on a wooden table",
  ),
  fruits: unsplash(
    "1610832958506-aa56368176cf",
    "Fresh fruit including papaya, pineapple, grapes, citrus and kiwi",
  ),
  fish: unsplash("1510130387422-82bed34b37e9", "Two fresh whole fish on a plate", "50% 45%"),
  eggs: unsplash("1506976785307-8732e854ad03", "Brown eggs in a tray"),
  rice: unsplash("1586201375761-83865001e31c", "Uncooked long-grain rice"),
  pulses: unsplash("1515543904379-3d757afe72e4", "A glass bowl of roasted chickpeas", "50% 40%"),
  cleaning: unsplash("1585421514284-efb74c2b69ba", "Gloved hands cleaning a surface with spray"),
  market: unsplash("1542838132-92c53300491e", "Shelves of fresh vegetables at a grocery market"),
};

export const PREVIEW_PHOTOS: Record<
  "hero" | "fresh" | "offers" | "sourcing" | "delivery",
  { intent: string; photo?: PhotoSource }
> = {
  hero: { intent: "Fresh fruit and vegetables", photo: PHOTOS.fruits },
  fresh: { intent: "Leafy greens and vegetables", photo: PHOTOS.vegetables },
  offers: { intent: "Pantry staples: rice, lentils and cooking oil", photo: PHOTOS.rice },
  sourcing: { intent: "A local grocery market", photo: PHOTOS.market },
  delivery: { intent: "A rider delivering groceries to a home" },
};

export type PreviewCategory = { name: string; nameBn: string; href: string; photo?: PhotoSource };

export const PREVIEW_CATEGORIES: PreviewCategory[] = [
  { name: "Fruits & Vegetables", nameBn: "ফল ও সবজি", href: "#", photo: PHOTOS.vegetables },
  { name: "Meat & Fish", nameBn: "মাছ ও মাংস", href: "#", photo: PHOTOS.fish },
  { name: "Dairy & Eggs", nameBn: "দুধ ও ডিম", href: "#", photo: PHOTOS.eggs },
  { name: "Bakery", nameBn: "বেকারি", href: "#" },
  { name: "Rice, Lentils & Essentials", nameBn: "চাল, ডাল ও নিত্যপণ্য", href: "#", photo: PHOTOS.pulses },
  { name: "Snacks & Beverages", nameBn: "স্ন্যাকস ও পানীয়", href: "#" },
  { name: "Household Cleaning", nameBn: "ঘর পরিষ্কার", href: "#", photo: PHOTOS.cleaning },
  { name: "Personal Care", nameBn: "ব্যক্তিগত যত্ন", href: "#" },
  { name: "Baby Care", nameBn: "শিশুর যত্ন", href: "#" },
  { name: "Kitchen Essentials", nameBn: "রান্নাঘর", href: "#" },
];

// Illustrative prices for layout review, not a price list.
export const PREVIEW_POPULAR: ProductCardData[] = [
  { href: "#", name: "Miniket Rice", unitLabel: "5 kg", price: 42500, stock: 40 },
  { href: "#", name: "Farm Eggs (brown)", unitLabel: "12 pcs", price: 16500, stock: 25 },
  {
    href: "#",
    name: "Fresh Rui Fish, cleaned",
    unitLabel: "1 kg",
    price: 38000,
    compareAtPrice: 42000,
    stock: 3,
  },
  { href: "#", name: "Pasteurised Milk", unitLabel: "1 L", price: 9500, stock: 30 },
  { href: "#", name: "Masoor Dal (red lentils)", unitLabel: "1 kg", price: 13500, stock: 18 },
];

export const PREVIEW_FRESH: ProductCardData[] = [
  { href: "#", name: "Tomatoes", unitLabel: "500 g", price: 4000, stock: 20 },
  { href: "#", name: "Green Chillies", unitLabel: "250 g", price: 3000, stock: 15 },
  { href: "#", name: "Potatoes (Diamond)", unitLabel: "1 kg", price: 5500, stock: 50 },
  { href: "#", name: "Bananas (Sagor)", unitLabel: "12 pcs", price: 12000, compareAtPrice: 13500, stock: 8 },
];

export const PREVIEW_HOUSEHOLD: ProductCardData[] = [
  { href: "#", name: "Laundry Detergent Powder", unitLabel: "1 kg", price: 18500, stock: 12 },
  { href: "#", name: "Liquid Dishwash Refill, Lemon", unitLabel: "500 ml", price: 11000, stock: 0 },
  { href: "#", name: "Floor Cleaner", unitLabel: "1 L", price: 19500, compareAtPrice: 22000, stock: 9 },
  { href: "#", name: "Kitchen Towels", unitLabel: "2 rolls", price: 14000, stock: 14 },
];
