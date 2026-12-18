import type { PhotoSource } from "@/components/media/photo";
import { PHOTOS } from "./home-preview";

/**
 * Editorial photos for the live site, chosen by the owner (Unsplash License).
 * Category photos are used until a category gets its own image in the admin.
 */
export const CATEGORY_PHOTOS: Record<string, PhotoSource> = {
  "fruits-vegetables": PHOTOS.vegetables,
  "meat-fish": PHOTOS.fish,
  "dairy-eggs": PHOTOS.eggs,
  "rice-lentils-essentials": PHOTOS.pulses,
  "household-cleaning": PHOTOS.cleaning,
};

export const SITE_PHOTOS = {
  hero: PHOTOS.fruits,
  fresh: PHOTOS.vegetables,
  staples: PHOTOS.rice,
  sourcing: PHOTOS.market,
};
