import { useEffect } from "react";
import { HERO_PICKER_HEROES, heroPickerPortraitSrc } from "@/lib/hero-picker-catalog";
import { SHOPKEEPER_CATALOG_ITEMS } from "@/lib/shopkeeper-catalog";
import { HERO_ATTRIBUTE_ICONS } from "./hero-picker";
import { heroPreloadSources, startPreload, type NetworkInformation } from "./hero-preload";

export function useHeroPreload() {
  useEffect(() => {
    const sources = heroPreloadSources({
      connection: (navigator as Navigator & { connection?: NetworkInformation }).connection,
      heroArt: [
        ...Object.values(HERO_ATTRIBUTE_ICONS),
        ...HERO_PICKER_HEROES.map((hero) => heroPickerPortraitSrc(hero.image)),
      ],
      itemArt: SHOPKEEPER_CATALOG_ITEMS.map((item) => item.image),
    });
    return startPreload(sources, () => new window.Image());
  }, []);
}
