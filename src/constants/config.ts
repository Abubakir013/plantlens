export const PAYMENTS_ENABLED = false;

// When true, the full onboarding flow runs on every dev launch so it can be
// tested end-to-end. Has zero effect in production: __DEV__ is false there.
export const DEV_ALWAYS_SHOW_ONBOARDING = false;

// Real reviews shown in the testimonials screen. Leave empty until moderated.
export const REAL_REVIEWS: { text: string; author: string }[] = [];

// Placeholder reviews for visual preview only — never shown in release builds.
export const PREVIEW_REVIEWS: { text: string; author: string }[] = [
  {
    text:   "Saved my 10-year-old ficus that was dropping every leaf. Three weeks with PlantLens and it's blooming again.",
    author: 'Emma L.',
  },
  {
    text:   "Finally understood why my monstera's leaves were turning yellow. One photo and a few seconds later I knew what to do.",
    author: 'Alina K.',
  },
];
