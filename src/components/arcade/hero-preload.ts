import { firstPartyArtSrc } from "@/lib/steam-art.mjs";

export const PRELOAD_CONCURRENCY = 3;

export type NetworkInformation = { saveData?: boolean; effectiveType?: string };

export type PreloadImage = Pick<HTMLImageElement, "decoding" | "fetchPriority" | "onload" | "onerror" | "src">;

export function heroPreloadSources({
  connection,
  heroArt,
  itemArt,
}: {
  connection: NetworkInformation | undefined;
  heroArt: readonly string[];
  itemArt: readonly string[];
}): string[] {
  if (connection?.saveData) return [];
  const fastEnough = !connection?.effectiveType || connection.effectiveType === "4g";
  return [...heroArt, ...(fastEnough ? itemArt : [])].map((src) => firstPartyArtSrc(src));
}

export function startPreload(sources: readonly string[], createImage: () => PreloadImage): () => void {
  const queue = [...sources];
  let stopped = false;
  const next = () => {
    if (stopped) return;
    const src = queue.shift();
    if (!src) return;
    const image = createImage();
    image.decoding = "async";
    image.fetchPriority = "low";
    image.onload = next;
    image.onerror = next;
    image.src = src;
  };
  for (let lane = 0; lane < PRELOAD_CONCURRENCY; lane += 1) next();
  return () => {
    stopped = true;
  };
}
