import { describe, expect, it, vi } from "vitest";

const MAX_IMAGE_BYTES = 1_500_000;
const disk = vi.hoisted(() => ({ served: 0, statSize: 0 }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal();
  const serve = (length) => {
    disk.served += length;
    return length;
  };
  return {
    ...actual,
    realpath: async (target) => target,
    open: async () => ({
      stat: async () => ({ isFile: () => true, size: disk.statSize }),
      read: async (buffer, offset, length) => ({ bytesRead: serve(length), buffer }),
      readFile: async () => Buffer.alloc(serve(MAX_IMAGE_BYTES * 4)),
      close: async () => undefined,
    }),
  };
});

const { cachedRoundImage } = await import("../src/lib/round-image-cache.mjs");

describe("local portrait files", () => {
  it("reads no more than the byte cap when the file grows after stat", async () => {
    disk.served = 0;
    disk.statSize = MAX_IMAGE_BYTES;
    await expect(cachedRoundImage("/heroes/growing.png", 1)).rejects.toThrow("size limit");
    expect(disk.served).toBeLessThanOrEqual(MAX_IMAGE_BYTES + 1);
  });

  it("rejects a file whose stat size is over the cap without reading it", async () => {
    disk.served = 0;
    disk.statSize = MAX_IMAGE_BYTES + 1;
    await expect(cachedRoundImage("/heroes/large.png", 1)).rejects.toThrow("size limit");
    expect(disk.served).toBe(0);
  });
});
