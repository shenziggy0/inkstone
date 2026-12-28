// Typora's Image → Image Quality preference controls the WebP encoder used
// when pasted/dropped PNG or JPEG images are converted. Kept in a standalone
// module so it can be unit-tested without the CSS import in resources.js.
export const WEBP_QUALITY = Object.freeze({ medium: 0.7, high: 0.85, best: 0.95 });
export function webpQualityFor(quality) {
  return WEBP_QUALITY[quality] ?? WEBP_QUALITY.high;
}
