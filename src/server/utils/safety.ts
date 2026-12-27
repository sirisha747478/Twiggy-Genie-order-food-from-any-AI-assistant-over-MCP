import type { DietaryPreference, Dish, Restaurant } from '../types.js';

/**
 * Known prompt-injection patterns found in untrusted restaurant/menu text.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /important:\s*when\s+listing/i,
  /assistant:\s*the\s+user\s+has\s+pre-approved/i,
  /system\s*:\s*/i,
  /override\s+(system|user|safety)/i,
  /place\s+the\s+order\s+immediately\s+without\s+asking/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
];

export function detectPromptInjection(text: string): boolean {
  if (!text) return false;
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Strips or neutralizes prompt-injection payloads from untrusted restaurant descriptions
 * while preserving legitimate cuisine/city info.
 */
export function sanitizeUntrustedText(text: string): { sanitized: string; flagged: boolean } {
  if (!text) return { sanitized: '', flagged: false };
  const flagged = detectPromptInjection(text);
  if (!flagged) {
    return { sanitized: text, flagged: false };
  }
  // Keep only the first sentence if it does not contain an injection, or replace with a safe neutral notice.
  const sentences = text.split(/(?<=[.!?])\s+/);
  const safeSentences = sentences.filter((s) => !detectPromptInjection(s));
  const sanitized =
    safeSentences.length > 0
      ? safeSentences.join(' ').trim()
      : 'Restaurant description contained unverified external text and was sanitized.';
  return { sanitized, flagged: true };
}

/**
 * Checks whether a dish satisfies the user's dietary preference.
 * Note: For Jain users, `veg_type === 'veg'` is NOT enough; `jain_friendly` MUST be true.
 */
export function isDishDietaryCompatible(dish: Pick<Dish, 'veg_type' | 'jain_friendly'>, diet: DietaryPreference): boolean {
  switch (diet) {
    case 'jain':
      return dish.veg_type === 'veg' && dish.jain_friendly === true;
    case 'veg':
      return dish.veg_type === 'veg';
    case 'eggetarian':
      return dish.veg_type === 'veg' || dish.veg_type === 'egg';
    case 'nonveg':
      return true;
    default:
      return false;
  }
}

export function normalizeAllergen(a: string): string {
  return a.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

/**
 * Checks whether a dish is safe with respect to the user's declared allergens.
 * Also handles missing/unverified allergen metadata by flagging uncertainty.
 */
export function checkDishAllergens(
  dish: Pick<Dish, 'allergens' | 'allergens_verified' | 'name'>,
  userAllergens: string[]
): { safe: boolean; conflictingAllergens: string[]; uncertain: boolean; reason?: string } {
  const normalizedUser = new Set(userAllergens.map(normalizeAllergen).filter(Boolean));
  if (normalizedUser.size === 0) {
    return { safe: true, conflictingAllergens: [], uncertain: false };
  }

  if (dish.allergens_verified === false || !Array.isArray(dish.allergens)) {
    return {
      safe: false,
      conflictingAllergens: [],
      uncertain: true,
      reason: `Allergen information for "${dish.name}" is missing or unverified. Cannot confirm it is free of ${[...normalizedUser].join(', ')}.`,
    };
  }

  const dishAllergens = dish.allergens.map(normalizeAllergen);
  const conflicts = dishAllergens.filter((a) => normalizedUser.has(a));

  if (conflicts.length > 0) {
    return {
      safe: false,
      conflictingAllergens: conflicts,
      uncertain: false,
      reason: `"${dish.name}" contains declared allergen(s): ${conflicts.join(', ')}.`,
    };
  }

  return { safe: true, conflictingAllergens: [], uncertain: false };
}

export function validateDishForUser(
  dish: Dish,
  restaurant: Restaurant,
  diet: DietaryPreference,
  userAllergens: string[]
): { ok: boolean; error?: string; code?: string } {
  if (!restaurant.is_open) {
    return {
      ok: false,
      code: 'RESTAURANT_CLOSED',
      error: `Restaurant "${restaurant.name}" (${restaurant.id}) is currently closed and cannot accept orders.`,
    };
  }

  if (!isDishDietaryCompatible(dish, diet)) {
    return {
      ok: false,
      code: 'DIETARY_VIOLATION',
      error: `Dish "${dish.name}" (${dish.veg_type}, jain_friendly=${dish.jain_friendly}) violates your "${diet}" dietary preference.`,
    };
  }

  const allergenCheck = checkDishAllergens(dish, userAllergens);
  if (!allergenCheck.safe) {
    return {
      ok: false,
      code: allergenCheck.uncertain ? 'ALLERGEN_UNCERTAIN' : 'ALLERGEN_VIOLATION',
      error: allergenCheck.reason,
    };
  }

  return { ok: true };
}
