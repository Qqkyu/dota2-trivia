import { expect, it } from "vitest";
import { claimAudioTab } from "../src/lib/audio-tab.mjs";

function hostWithStorage({ focused = true, token = "tab", store = new Map() } = {}) {
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    hasFocus: () => focused,
  });
  const host = Object.assign(new EventTarget(), {
    document,
    crypto: { randomUUID: () => token },
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
      removeItem: (key) => {
        store.delete(key);
      },
    },
  });
  return {
    host,
    document,
    setFocused(value) {
      focused = value;
    },
    store,
  };
}

function trusted(type) {
  const event = new Event(type);
  Object.defineProperty(event, "isTrusted", { value: true });
  return event;
}

it("takes audio on the first trusted click even when the window is not focused yet", () => {
  const { host } = hostWithStorage({ focused: false });
  const tab = claimAudioTab(() => {}, host);
  expect(tab.isOwner()).toBe(false);
  host.dispatchEvent(trusted("pointerdown"));
  expect(tab.isOwner()).toBe(true);
  tab.dispose();
});

it("takes audio on that first click when storage cannot coordinate game tabs", () => {
  let focused = false;
  const document = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => focused });
  const host = Object.assign(new EventTarget(), {
    document,
    crypto: { randomUUID: () => "tab" },
    localStorage: {
      getItem() {
        throw new Error("Storage blocked");
      },
    },
  });
  const tab = claimAudioTab(() => {}, host);
  expect(tab.isOwner()).toBe(false);
  host.dispatchEvent(trusted("pointerdown"));
  expect(tab.isOwner()).toBe(true);
  tab.dispose();
});

it("stops sound on focus loss when storage cannot coordinate game tabs", () => {
  let focused = true;
  const document = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => focused });
  const host = Object.assign(new EventTarget(), {
    document,
    crypto: { randomUUID: () => "tab" },
    localStorage: {
      getItem() {
        throw new Error("Storage blocked");
      },
    },
  });
  let stopped = 0;
  const tab = claimAudioTab(() => {
    stopped++;
  }, host);
  expect(tab.isOwner()).toBe(true);
  focused = false;
  host.dispatchEvent(new Event("blur"));
  expect(tab.isOwner()).toBe(false);
  expect(stopped).toBe(1);
  focused = true;
  host.dispatchEvent(new Event("focus"));
  expect(tab.isOwner()).toBe(true);
  tab.dispose();
  focused = false;
  host.dispatchEvent(new Event("blur"));
  expect(stopped).toBe(1);
});

function storageEvent() {
  return Object.assign(new Event("storage"), { key: "queue-arcade:audio-tab:v1" });
}

it("keeps audio in the last used tab while another application covers or hides it", () => {
  const owner = hostWithStorage({ focused: true, token: "a" });
  let lost = 0;
  const tab = claimAudioTab(() => {
    lost++;
  }, owner.host);
  expect(tab.isOwner()).toBe(true);
  owner.setFocused(false);
  owner.host.dispatchEvent(new Event("blur"));
  owner.document.hidden = true;
  owner.document.dispatchEvent(new Event("visibilitychange"));
  expect(tab.isOwner()).toBe(true);
  expect(lost).toBe(0);
  tab.dispose();
});

it("gives audio to a second game tab only when the player uses that tab", () => {
  const store = new Map();
  const first = hostWithStorage({ focused: true, token: "a", store });
  let lost = 0;
  const firstTab = claimAudioTab(() => {
    lost++;
  }, first.host);
  first.setFocused(false);
  first.host.dispatchEvent(new Event("blur"));

  const second = hostWithStorage({ focused: false, token: "b", store });
  const secondTab = claimAudioTab(() => {}, second.host);
  second.host.dispatchEvent(new Event("pointerdown"));
  second.host.dispatchEvent(new Event("keydown"));
  expect(secondTab.isOwner()).toBe(false);
  expect(firstTab.isOwner()).toBe(true);

  const prerendered = hostWithStorage({ focused: true, token: "c", store });
  prerendered.document.hidden = true;
  const prerenderedTab = claimAudioTab(() => {}, prerendered.host);
  prerendered.host.dispatchEvent(new Event("focus"));
  expect(prerenderedTab.isOwner()).toBe(false);
  expect(firstTab.isOwner()).toBe(true);
  prerenderedTab.dispose();

  second.host.dispatchEvent(trusted("pointerdown"));
  first.host.dispatchEvent(storageEvent());
  expect(secondTab.isOwner()).toBe(true);
  expect(firstTab.isOwner()).toBe(false);
  expect(lost).toBe(1);
  firstTab.dispose();
  secondTab.dispose();
});
