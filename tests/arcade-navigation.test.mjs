import { describe, expect, it } from "vitest";
import { LIVE_ARCADE_MODES, PUBLIC_ARCADE_MODE } from "../src/lib/arcade-games.mjs";
import {
  ARCADE_LOBBY_PATH,
  PARTY_ARCADE_PATH,
  PUBLIC_ARCADE_PATH,
  arcadeViewForPathname,
} from "../src/lib/arcade-navigation.mjs";

describe("arcade navigation routes", () => {
  it("exposes one public arcade mode and distinct canonical paths", () => {
    expect([...LIVE_ARCADE_MODES]).toEqual([PUBLIC_ARCADE_MODE]);
    expect(ARCADE_LOBBY_PATH).toBe("/");
    expect(PUBLIC_ARCADE_PATH).toBe("/play");
    expect(PARTY_ARCADE_PATH).toBe("/party");
    expect(arcadeViewForPathname(ARCADE_LOBBY_PATH)).toBe("lobby");
    expect(arcadeViewForPathname(PUBLIC_ARCADE_PATH)).toBe("play");
    expect(arcadeViewForPathname(PARTY_ARCADE_PATH)).toBe("party");
    expect(arcadeViewForPathname("/calibration")).toBe("lobby");
  });
});
