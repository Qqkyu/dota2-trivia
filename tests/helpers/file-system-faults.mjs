import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { vi } from "vitest";

export const fileSystem = createRequire(import.meta.url)("node:fs/promises");

export function failDirectorySync(directory) {
  const open = fileSystem.open;
  return vi
    .spyOn(fileSystem, "open")
    .mockImplementation((target, flags, ...rest) =>
      target === directory && flags === "r"
        ? Promise.reject(new Error("Test directory sync failure"))
        : open(target, flags, ...rest),
    );
}

export function failReplacement(filePath, shouldFail) {
  const rename = fileSystem.rename;
  return vi.spyOn(fileSystem, "rename").mockImplementation(async (from, to) => {
    if (to === filePath && shouldFail(JSON.parse(await readFile(from, "utf8")))) {
      throw new Error("Test file replacement failure");
    }
    return rename(from, to);
  });
}
