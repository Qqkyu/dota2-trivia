import { en } from "./messages/en";
import type { Translate } from "./translator";
import type { MessageKey } from "./types";

const CATEGORIES = new Set([
  "Abilities",
  "Cooldowns",
  "Damage",
  "Esports",
  "Heroes",
  "History",
  "Items",
  "Mana",
  "Recipes",
]);

export function categoryLabel(t: Translate, category: string) {
  return CATEGORIES.has(category) ? t(`category.${category}` as MessageKey) : category;
}

export function kindLabel(t: Translate, kind: string) {
  const key = `kind.${kind}`;
  return key in en ? t(key as MessageKey) : kind.replaceAll("-", " ");
}
