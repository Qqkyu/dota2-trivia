const CURRENT_NAMES = {
  npc_dota_hero_obsidian_destroyer: "Outworld Destroyer",
  npc_dota_hero_ringmaster: "Ringmaster",
};

export function heroDisplayName(key, fallback) {
  return CURRENT_NAMES[key] ?? fallback;
}
