import type { Metadata, Viewport } from "next";
import { Fraunces, Hind_Siliguri, Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  display: "swap",
});

// Bangla text and the ৳ sign only. Not preloaded: the browser fetches a weight only when a
// page actually shows Bengali characters (unicode-range), which keeps first load light on 4G.
const hindSiliguri = Hind_Siliguri({
  variable: "--font-hind-siliguri",
  subsets: ["bengali"],
  weight: ["400", "500", "600"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: {
    default: "Gulshan Home — Groceries and daily essentials delivered",
    template: "%s · Gulshan Home",
  },
  description:
    "Groceries, fresh produce and daily essentials from trusted local stores, delivered to Gulshan 1, Gulshan 2 and Banani.",
};

export const viewport: Viewport = {
  themeColor: "#1F5D3A",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable} ${hindSiliguri.variable} h-full`}>
      <body className="flex min-h-full flex-col bg-cream text-ink-900">{children}</body>
    </html>
  );
}
