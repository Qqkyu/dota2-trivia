import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { failDirectorySync, fileSystem } from "./helpers/file-system-faults.mjs";
import { sourceStores } from "./helpers/source-store-loader.mjs";

describe("commitJsonState", () => {
  let directory, files, filePath;
  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), "queue-atomic-test-"));
    filePath = path.join(directory, "state.json");
    files = sourceStores()("atomic-json-file");
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  it("adopts the state after a successful write", async () => {
    const adopted = [];
    await files.commitJsonState(filePath, { value: 1 }, (state) => adopted.push(state));
    expect(adopted).toEqual([{ value: 1 }]);
    expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({ value: 1 });
  });

  it("adopts the state and still fails when the file was replaced but not synchronized", async () => {
    failDirectorySync(directory);
    const adopted = [];
    await expect(files.commitJsonState(filePath, { value: 2 }, (state) => adopted.push(state))).rejects.toBeInstanceOf(
      files.CommittedFileWriteError,
    );
    expect(adopted).toEqual([{ value: 2 }]);
    expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual({ value: 2 });
  });

  it("keeps the old state when the file was never replaced", async () => {
    vi.spyOn(fileSystem, "rename").mockRejectedValue(new Error("Test rename failure"));
    const adopted = [];
    await expect(files.commitJsonState(filePath, { value: 3 }, (state) => adopted.push(state))).rejects.toThrow(
      "Test rename failure",
    );
    expect(adopted).toEqual([]);
  });
});
