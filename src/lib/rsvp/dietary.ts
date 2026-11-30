// Canonical dietary categories, tuned for Indian events. Allergies are kept separate
// from preferences because a caterer must treat them as safety items.
export const DIETARY_LABELS: Record<string, string> = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  jain: "Jain",
  eggetarian: "Eggetarian",
  no_onion_garlic: "No onion or garlic",
  halal: "Halal",
  no_beef: "No beef",
  no_pork: "No pork",
  gluten_free: "Gluten-free",
  lactose_free: "Lactose-free",
  diabetic: "Diabetic-friendly",
  nut_allergy: "Nut allergy",
  shellfish_allergy: "Shellfish allergy",
  egg_allergy: "Egg allergy",
  other_allergy: "Other allergy",
};

export const ALLERGY_KEYS = new Set(["nut_allergy", "shellfish_allergy", "egg_allergy", "other_allergy"]);

export function dietaryLabel(key: string): string {
  if (DIETARY_LABELS[key]) return DIETARY_LABELS[key];
  if (key.startsWith("other:")) {
    const t = key.slice(6).trim();
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Other";
  }
  return key;
}

const PATTERNS: [RegExp, string][] = [
  [/\bjain\b/i, "jain"],
  [/\bvegan\b|plant[- ]based/i, "vegan"],
  [/\beggetarian\b|veg(etarian)? (but|plus) eggs?|eggs? (are )?(ok|fine)|eat eggs? but|eggs? but no meat/i, "eggetarian"],
  [/\b(no|without) (onion|garlic)|onion[- ]garlic|satvik|sattvic/i, "no_onion_garlic"],
  [/\bhalal\b/i, "halal"],
  [/\bno beef\b|don'?t eat beef|beef[- ]free/i, "no_beef"],
  [/\bno pork\b|don'?t eat pork|pork[- ]free/i, "no_pork"],
  [/gluten|coeliac|celiac/i, "gluten_free"],
  [/lactose|dairy[- ]free|no dairy/i, "lactose_free"],
  [/diabet|sugar[- ]free/i, "diabetic"],
  [/(nut|peanut|almond|cashew|walnut)s? ?(allerg|free)|allergic to (pea)?nuts?/i, "nut_allergy"],
  [/(shellfish|prawn|shrimp|crab|seafood) ?allerg|allergic to (shellfish|prawns?|shrimp|seafood)/i, "shellfish_allergy"],
  [/egg allerg|allergic to eggs?/i, "egg_allergy"],
  [/\b(veg|vegetarian|shakahari|pure veg|veggie)\b/i, "vegetarian"],
];

// Keyword fallback used when the AI is unavailable. Returns categories for the guest only.
export function detectDietary(text: string): string[] {
  const found = new Set<string>();
  for (const [re, key] of PATTERNS) if (re.test(text)) found.add(key);
  // "non veg" / "non-vegetarian" is not a requirement.
  if (/\bnon[- ]?veg/i.test(text)) found.delete("vegetarian");
  if (found.has("vegan") || found.has("jain") || found.has("eggetarian")) found.delete("vegetarian");
  if (/allerg/i.test(text) && ![...found].some((k) => ALLERGY_KEYS.has(k))) found.add("other_allergy");
  return [...found];
}

export function normaliseKey(raw: string): string {
  const k = raw.trim().toLowerCase().replace(/[\s\-]+/g, "_");
  if (DIETARY_LABELS[k]) return k;
  const detected = detectDietary(raw);
  if (detected.length) return detected[0];
  return `other:${raw.trim().toLowerCase().slice(0, 40)}`;
}
