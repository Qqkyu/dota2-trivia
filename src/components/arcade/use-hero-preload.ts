import { useEffect, useRef } from "react";
import { HERO_PICKER_HEROES, heroPickerPortraitSrc } from "@/lib/hero-picker";
import { SHOPKEEPER_CATALOG_ITEMS } from "@/lib/shopkeeper-catalog";
import { HERO_ATTRIBUTE_ICONS } from "./hero-picker";
import { firstPartyArtSrc } from "@/lib/steam-art.mjs";

const PRELOAD_CONCURRENCY = 3;

type NetworkInformation = { saveData?: boolean; effectiveType?: string };

export function useHeroPreload() {
  const stoppedRef = useRef(false);

  useEffect(() => {
    stoppedRef.current = false;
    const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
    if (connection?.saveData) return;
    const fastEnough = !connection?.effectiveType || connection.effectiveType === "4g";
    const queue = [
      ...Object.values(HERO_ATTRIBUTE_ICONS),
      ...HERO_PICKER_HEROES.map((hero) => heroPickerPortraitSrc(hero.image)),
      ...(fastEnough ? SHOPKEEPER_CATALOG_ITEMS.map((item) => item.image) : []),
    ].map((src) => firstPartyArtSrc(src));
    const next = () => {
      if (stoppedRef.current) return;
      const src = queue.shift();
      if (!src) return;
      const image = new window.Image();
      image.decoding = "async";
      image.fetchPriority = "low";
      image.onload = next;
      image.onerror = next;
      image.src = src;
    };
    for (let lane = 0; lane < PRELOAD_CONCURRENCY; lane += 1) next();

    return () => {
      stoppedRef.current = true;
    };
  }, []);
}
