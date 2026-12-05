import { describe, expect, it } from "vitest";
import { heroPreloadSources, startPreload } from "../src/components/arcade/hero-preload";
import { HERO_PICKER_HEROES, heroPickerPortraitSrc } from "../src/lib/hero-picker-catalog";
import { SHOPKEEPER_CATALOG_ITEMS } from "../src/lib/shopkeeper-catalog";

const heroArt = [
  "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/icons/hero_strength.png",
  ...HERO_PICKER_HEROES.map((hero) => heroPickerPortraitSrc(hero.image)),
];
const itemArt = SHOPKEEPER_CATALOG_ITEMS.map((item) => item.image);

function imageHarness() {
  const images = [];
  const createImage = () => {
    const image = { decoding: "", fetchPriority: "", onload: null, onerror: null, src: "" };
    images.push(image);
    return image;
  };
  const inFlight = () => images.filter((image) => !image.settled);
  const settle = (image, outcome = "onload") => {
    image.settled = true;
    image[outcome]();
  };
  return { images, createImage, inFlight, settle };
}

describe("hero and item art preload", () => {
  it("requests every image from this site's art route, never from Valve", () => {
    const sources = heroPreloadSources({ connection: undefined, heroArt, itemArt });
    expect(sources.length).toBe(heroArt.length + itemArt.length);
    for (const src of sources) {
      expect(src.startsWith("/")).toBe(true);
      expect(src).not.toContain("://");
    }
  });

  it("loads hero art before item art, and item art only on 4G or an unknown connection", () => {
    const all = heroPreloadSources({ connection: undefined, heroArt, itemArt });
    expect(heroPreloadSources({ connection: { effectiveType: "4g" }, heroArt, itemArt })).toEqual(all);
    expect(all.slice(0, heroArt.length)).toEqual(
      heroPreloadSources({ connection: { effectiveType: "3g" }, heroArt, itemArt }),
    );
    expect(heroPreloadSources({ connection: { effectiveType: "slow-2g" }, heroArt, itemArt })).toHaveLength(
      heroArt.length,
    );
    expect(heroPreloadSources({ connection: { saveData: true, effectiveType: "4g" }, heroArt, itemArt })).toEqual([]);
  });

  it("keeps at most three low-priority requests in flight and moves on after errors", () => {
    const { images, createImage, inFlight, settle } = imageHarness();
    const sources = Array.from({ length: 8 }, (_, index) => `/api/art/${index}.png`);
    startPreload(sources, createImage);
    expect(inFlight()).toHaveLength(3);
    settle(images[0]);
    settle(images[1], "onerror");
    expect(inFlight()).toHaveLength(3);
    while (inFlight().length) {
      expect(inFlight().length).toBeLessThanOrEqual(3);
      settle(inFlight()[0]);
    }
    expect(images.map((image) => image.src)).toEqual(sources);
    expect(images.every((image) => image.fetchPriority === "low")).toBe(true);
  });

  it("starts no new request after it is stopped", () => {
    const { images, createImage, settle } = imageHarness();
    const stop = startPreload(["/a.png", "/b.png", "/c.png", "/d.png"], createImage);
    stop();
    settle(images[0]);
    expect(images).toHaveLength(3);
  });
});
