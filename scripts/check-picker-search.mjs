#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { assertStays, click, openPlaywrightBrowser, press } from "./lib/playwright-browser.mjs";

const appUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const json = { "Content-Type": "application/json", Origin: new URL(appUrl).origin };

async function post(path, body) {
  const response = await fetch(`${appUrl}${path}`, { method: "POST", headers: json, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const pickerState = `(() => {
  const picker = document.querySelector('[data-testid="hero-picker"]');
  const heroes = [...document.querySelectorAll('[data-testid="hero-picker-hero"]')];
  const rect=node=>{const r=node.getBoundingClientRect();return {top:r.top,left:r.left,width:r.width,height:r.height};};
  return {
    locked: picker?.dataset.locked,
    searching: picker?.dataset.searching,
    query: document.querySelector('[data-testid="hero-search"]')?.dataset.query ?? "",
    matches: heroes.filter((hero) => hero.dataset.searchMatch === "true").length,
    selected: heroes.find((hero) => hero.dataset.state === "selected")?.dataset.heroKey ?? null,
    correctName: heroes.find((hero) => hero.dataset.state === "correct")?.getAttribute("aria-label") ?? null,
    status: document.querySelector('[data-testid="hero-picker-status"]')?.textContent?.replace(/\\s+/g, " ").trim() ?? "",
    height: Math.round(picker?.getBoundingClientRect().height ?? 0),
    top: Math.round(picker?.getBoundingClientRect().top ?? 0),
    phase: document.querySelector("main")?.dataset.phase,
    rosterCount:heroes.length,
    enabledControls:picker?.querySelectorAll('button:not(:disabled),input:not(:disabled)').length,
    searchPresent:!!picker?.querySelector('[data-testid="hero-search-input"]'),
    controls:Object.fromEntries(['hero-search-input','hero-picker-status','hero-picker-board'].flatMap(id=>{
      const node=picker?.querySelector('[data-testid="'+id+'"]');return node?[[id,rect(node)]]:[];
    })),
    cards:heroes.map(hero=>({key:hero.dataset.heroKey,state:hero.dataset.state,
      label:hero.getAttribute('aria-label'),name:hero.querySelector(':scope > strong')?.textContent??null,
      share:hero.querySelector(':scope > i')?.textContent??null,disabled:hero.matches(':disabled')})),
  };
})()`;

const storeState = `(() => {
  const store = document.querySelector('[data-testid="shopkeeper-store"]');
  const slots = [...document.querySelectorAll('[data-testid="shopkeeper-recipe-slot"]:not([data-empty="true"])')];
  return {
    locked: store?.dataset.locked,
    query: document.querySelector('[data-testid="shopkeeper-search-field"]')?.value ?? "",
    items: document.querySelectorAll('[data-testid="shopkeeper-store-item"]').length,
    filledSlots: slots.length,
    recipe: Boolean(document.querySelector('[data-testid="shopkeeper-recipe-builder"]')),
  };
})()`;

const browser = await openPlaywrightBrowser({ viewport: { width: 1400, height: 1600 } });

async function shot(page, name) {
  if (!process.env.SHOT_DIR) return;
  const { data } = await page.send("Page.captureScreenshot", { format: "png" });
  await writeFile(join(process.env.SHOT_DIR, name), Buffer.from(data, "base64"));
}

async function checkHeroSearch() {
  const { page } = await browser.newPage({ viewport: { width: 1400, height: 1200 }, isolated: true });
  const hostId = `hero-search-host-${randomUUID()}`;
  const code = `H${Date.now().toString(36).slice(-5).toUpperCase()}`;
  try {
    if (process.env.SHOT_DIR) await mkdir(process.env.SHOT_DIR, { recursive: true });
    const createdParty = await post("/api/private-rooms", {
      playerId: hostId,
      code,
      name: "Hero",
      games: ["quote-hunt"],
    });
    if (createdParty.status !== 200) throw new Error(`Could not create a party (${createdParty.status}).`);
    const started = await post("/api/private-rooms/start", { playerId: hostId, code });
    if (started.status !== 200) throw new Error(`Could not start the party (${started.status}).`);

    await page.goto(`${appUrl}/play?room=${code}`);
    await page.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
    await page.waitFor(
      `document.querySelector("main")?.dataset.phase === "answering" && document.querySelectorAll('[data-testid="hero-picker-hero"]').length > 100 && Number(document.querySelector('[data-testid="round-timer"]')?.textContent) >= 8`,
      40_000,
    );
    await page.evaluate("document.fonts.ready.then(()=>true)");
    await page.evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    const idle = await page.evaluate(pickerState);
    if (!/^\d+ heroes$/i.test(idle.status)) {
      throw new Error(`Hero status line did not show the hero count: ${JSON.stringify(idle)}`);
    }

    await page.page.keyboard.type("s");
    await page.waitFor(`document.querySelector('[data-testid="hero-search"]')?.dataset.query === "s"`, 5_000);
    await press(page, "Enter");
    await assertStays(page, `document.querySelector('[data-testid="hero-picker"]')?.dataset.locked === "false"`, 200);
    const many = await page.evaluate(pickerState);
    if (many.locked !== "false" || many.matches < 2 || many.selected) {
      throw new Error(`Enter picked a hero with ${many.matches} matches: ${JSON.stringify(many)}`);
    }
    await press(page, "Escape");
    await page.waitFor(`(document.querySelector('[data-testid="hero-search"]')?.dataset.query ?? "") === ""`, 5_000);
    const cleared = await page.evaluate(pickerState);
    if (cleared.query !== "" || cleared.searching !== "false") {
      throw new Error(`Escape did not clear the hero search: ${JSON.stringify(cleared)}`);
    }

    await page.page.keyboard.type("anti");
    await page.waitFor(`document.querySelector('[data-testid="hero-search"]')?.dataset.query === "anti"`, 5_000);
    const single = await page.evaluate(pickerState);
    if (single.matches !== 1 || single.locked !== "false") {
      throw new Error(`"anti" did not leave exactly one hero: ${JSON.stringify(single)}`);
    }
    await press(page, "Enter");
    await page.waitFor(`document.querySelector('[data-testid="hero-picker"]')?.dataset.locked === "true"`, 5_000);
    const picked = await page.evaluate(pickerState);
    if (picked.selected !== "npc_dota_hero_antimage" || picked.query !== "") {
      throw new Error(`Enter did not pick Anti-Mage: ${JSON.stringify(picked)}`);
    }
    if (picked.status !== "Locked: Anti-Mage") throw new Error(`Lock status is wrong: ${JSON.stringify(picked)}`);
    if (picked.rosterCount !== idle.rosterCount || picked.rosterCount <= 100 || picked.enabledControls !== 0) {
      throw new Error(`Lock must retain the full disabled roster: ${JSON.stringify(picked)}`);
    }
    for (const [control, before] of Object.entries(idle.controls)) {
      const after = picked.controls[control];
      if (!after || Object.keys(before).some((edge) => Math.abs(after[edge] - before[edge]) > 1)) {
        throw new Error(`Answering-to-locked ${control} moved: ${JSON.stringify({ before, after })}`);
      }
    }
    await shot(page, "hero-locked.png");

    await page.waitFor(`document.querySelector("main")?.dataset.phase === "reveal"`, 25_000);
    await page.waitFor(
      `document.querySelectorAll('[data-testid="hero-picker-hero"]').length <= 2 && Boolean(document.querySelector('[data-testid="hero-picker-hero"][data-state="correct"]'))`,
      5_000,
    );
    const reveal = await page.evaluate(pickerState);
    await shot(page, "hero-reveal.png");
    if (!reveal.correctName || !reveal.status.startsWith(`Answer: ${reveal.correctName}`)) {
      throw new Error(`Reveal did not name the correct hero: ${JSON.stringify(reveal)}`);
    }
    if (reveal.correctName !== "Anti-Mage" && !reveal.status.endsWith("You picked Anti-Mage")) {
      throw new Error(`Reveal did not name the wrong pick: ${JSON.stringify(reveal)}`);
    }
    const expectedKeys = new Set([picked.selected, reveal.cards.find((card) => card.state === "correct")?.key]);
    if (reveal.rosterCount !== expectedKeys.size || reveal.cards.some((card) => !expectedKeys.has(card.key))) {
      throw new Error(`Reveal retained inactive heroes: ${JSON.stringify(reveal)}`);
    }
    if (reveal.height >= picked.height || reveal.searchPresent || reveal.enabledControls !== 0) {
      throw new Error(`Reveal must be compact with no enabled answer controls: ${JSON.stringify({ picked, reveal })}`);
    }
    if (reveal.cards.some((card) => !card.disabled || !card.name || card.name !== card.label)) {
      throw new Error(`Reveal cards must have visible hero names: ${JSON.stringify(reveal)}`);
    }
    const chosen = reveal.cards.find((card) => card.key === picked.selected);
    if (chosen?.state !== (chosen?.label === reveal.correctName ? "correct" : "wrong") || chosen?.share !== "100%") {
      throw new Error(`Party reveal lost the chosen result or share: ${JSON.stringify(reveal)}`);
    }
    if (process.env.SHOT_DIR) {
      await writeFile(
        join(process.env.SHOT_DIR, "hero-search.json"),
        JSON.stringify({ idle, many, single, picked, reveal }, null, 2) + "\n",
      );
    }
    console.log(
      `Validated hero search, stable locked controls, and compact party reveal naming ${reveal.correctName}.`,
    );
  } catch (error) {
    await shot(page, "hero-search-failure.png").catch(() => undefined);
    throw error;
  } finally {
    await page.close();
    await post("/api/private-rooms/leave", { playerId: hostId, code }).catch(() => undefined);
  }
}

async function checkShopSearch() {
  const { page } = await browser.newPage({ viewport: { width: 1400, height: 1600 }, isolated: true });
  try {
    await page.goto(`${appUrl}/party`);
    await page.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-setup"]'))`);
    await click(page, '[data-testid="private-room-choose-create"]');
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "create"`);

    await page.evaluate(`(() => {
      for (const card of document.querySelectorAll('[data-on="true"]')) card.click();
      document.querySelector('[data-testid="format-preview-stage-shopkeeper"]')?.closest("button")?.click();
    })()`);
    const partyCode = `S${Date.now().toString(36).slice(-5).toUpperCase()}`;
    await page.page.locator('[data-testid="private-room-join-code"]').fill(partyCode);
    await click(page, '[data-testid="private-room-create"]');
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-wait"]'))`);
    await click(page, '[data-testid="private-room-start"]');
    await page.waitFor(
      `Boolean(document.querySelector('[data-testid="shopkeeper-search"], [data-testid="shopkeeper-search-field"]'))`,
      12_000,
    );

    await page.setViewport(420, 800);
    await page.waitFor("window.innerWidth === 420");
    await page.evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    const phoneShop = await page.evaluate(`(() => {
      const store = document.querySelector('[data-testid="shopkeeper-store"]');
      const item = document.querySelector('[data-testid="shopkeeper-store-item"]');
      const prompt = document.querySelector('[data-testid="round-prompt"]');
      if (!store || !item) return { ok: false };
      const storeBox = store.getBoundingClientRect();
      const itemBox = item.getBoundingClientRect();
      const promptBox = prompt?.getBoundingClientRect();
      return {
        ok: true,
        storeH: Math.round(storeBox.height),
        itemInView: itemBox.bottom > 0 && itemBox.top < window.innerHeight,
        overlapPrompt: Boolean(
          promptBox &&
            storeBox.left < promptBox.right &&
            storeBox.right > promptBox.left &&
            storeBox.top < promptBox.bottom &&
            storeBox.bottom > promptBox.top,
        ),
      };
    })()`);
    if (!phoneShop.ok || phoneShop.storeH < 80 || !phoneShop.itemInView || phoneShop.overlapPrompt) {
      throw new Error(`Shopkeeper is unusable at 420px (${JSON.stringify(phoneShop)}).`);
    }
    await page.setViewport(1400, 1600);
    await page.waitFor("window.innerWidth === 1400");

    const before = await page.evaluate(`document.querySelectorAll('[data-testid="shopkeeper-store-item"]').length`);
    const searchField = page.page.locator('[data-testid="shopkeeper-search-field"]').first();
    await searchField.fill("blink");
    await page.waitFor(`document.querySelectorAll('[data-testid="shopkeeper-store-item"]').length < ${before}`, 5_000);
    const after = await page.evaluate(`document.querySelectorAll('[data-testid="shopkeeper-store-item"]').length`);
    if (!(before > after) || after < 1) {
      throw new Error(`Shop search did not filter items (${before} → ${after}).`);
    }

    await searchField.focus();
    await press(page, "Enter");
    await assertStays(
      page,
      `document.querySelector('[data-testid="shopkeeper-store"]')?.dataset.locked === "false"`,
      200,
    );
    const many = await page.evaluate(storeState);
    if (many.locked !== "false" || many.filledSlots !== 0 || many.query !== "blink") {
      throw new Error(`Enter picked an item with ${many.items} matches: ${JSON.stringify(many)}`);
    }

    await searchField.fill("blink dagger");
    await page.waitFor(`document.querySelectorAll('[data-testid="shopkeeper-store-item"]').length === 1`, 5_000);
    await searchField.focus();
    await press(page, "Enter");
    await page.waitFor(
      `(document.querySelector('[data-testid="shopkeeper-search-field"]')?.value ?? "") === ""`,
      5_000,
    );
    const picked = await page.evaluate(storeState);
    const pickedOk = picked.query === "" && (picked.recipe ? picked.filledSlots === 1 : picked.locked === "true");
    if (!pickedOk) throw new Error(`Enter did not pick the only item: ${JSON.stringify(picked)}`);
    console.log(`Validated Shopkeeper search (${before} → ${after} items) and Enter picks the only match.`);
  } finally {
    await page.close();
  }
}

try {
  await checkHeroSearch();
  await checkShopSearch();
} finally {
  await browser.close();
}
