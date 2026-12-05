import { rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

export async function stopChrome(chrome, userDataDir) {
  if (chrome.exitCode === null && chrome.signalCode === null) {
    const exited = new Promise((resolve) => chrome.once("exit", resolve));
    chrome.kill("SIGKILL");
    await Promise.race([exited, delay(5_000, undefined, { ref: false })]);
  }
  await rm(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => undefined);
}
