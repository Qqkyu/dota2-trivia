import { setTimeout as pause } from "node:timers/promises";
import { chromium } from "playwright";

function wrapTab(page, context, cdp, ownsContext) {
  async function evaluate(expression, arg) {
    if (typeof expression === "function") return page.evaluate(expression, arg);
    const result = await cdp.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
  }

  async function waitFor(expression, timeout = 30_000) {
    if (typeof expression === "function") {
      await page.waitForFunction(expression, undefined, { timeout });
      return;
    }
    const deadline = Date.now() + timeout;
    while (Date.now() <= deadline) {
      if (await evaluate(expression)) return;
      await pause(20);
    }
    throw new Error(`Timed out waiting for: ${expression}`);
  }

  function send(method, params = {}) {
    return cdp.send(method, params);
  }

  function once(method) {
    return new Promise((resolve) => cdp.once(method, resolve));
  }

  return {
    page,
    context,
    cdp,
    evaluate,
    waitFor,
    send,
    once,
    goto: (url, options = {}) => page.goto(url, { waitUntil: "domcontentloaded", ...options }),
    addInitScript: (script) => page.addInitScript(script),
    setViewport: (width, height) => page.setViewportSize({ width, height }),
    screenshot: (options) => page.screenshot(options),
    close: () => (ownsContext ? context.close() : page.close()),
  };
}

export async function openPlaywrightBrowser({
  muteAudio = true,
  viewport = { width: 1400, height: 1000 },
  args = [],
} = {}) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.BROWSER_EXECUTABLE || undefined,
    args: [...(muteAudio ? ["--mute-audio"] : []), "--autoplay-policy=user-gesture-required", ...args],
  });

  const sharedContext = await browser.newContext({
    viewport,
    permissions: ["clipboard-read", "clipboard-write"],
  });

  async function newPage({
    viewport: tabViewport = viewport,
    hasTouch = false,
    isMobile = false,
    deviceScaleFactor = 1,
    blockApi = false,
    cookies = [],
    locale,
    isolated = false,
  } = {}) {
    const needsContext =
      isolated || hasTouch || isMobile || deviceScaleFactor !== 1 || Boolean(locale) || cookies.length > 0;
    const context = needsContext
      ? await browser.newContext({
          viewport: tabViewport,
          hasTouch,
          isMobile,
          deviceScaleFactor,
          permissions: ["clipboard-read", "clipboard-write"],
          ...(locale ? { locale } : {}),
        })
      : sharedContext;
    if (cookies.length) await context.addCookies(cookies);
    const page = await context.newPage();
    if (!needsContext && (tabViewport.width !== viewport.width || tabViewport.height !== viewport.height)) {
      await page.setViewportSize(tabViewport);
    }
    if (blockApi) {
      await page.route("**/api/**", (route) => route.abort());
    }
    const cdp = await context.newCDPSession(page);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    return { page: wrapTab(page, context, cdp, needsContext) };
  }

  const first = await newPage({ blockApi: false });

  return {
    browser,
    page: first.page,
    newPage,
    async close() {
      await browser.close();
    },
  };
}

export async function click(tab, selector, index = 0) {
  const locator = tab.page.locator(selector).nth(index);
  await locator.scrollIntoViewIfNeeded();
  await locator.click();
}

export async function press(tab, key) {
  await tab.page.keyboard.press(key);
}

export async function waitUntil(
  check,
  { timeout = 15_000, interval = 40, message = "Timed out waiting for condition" } = {},
) {
  const deadline = Date.now() + timeout;
  while (Date.now() <= deadline) {
    const value = await check();
    if (value) return value;
    await pause(interval);
  }
  throw new Error(message);
}

export async function assertStays(tab, expression, durationMs, message) {
  const deadline = Date.now() + durationMs;
  while (Date.now() < deadline) {
    const ok = await tab.evaluate(expression);
    if (!ok) throw new Error(message ?? `Invariant broke during ${durationMs}ms window: ${expression}`);
    await pause(Math.min(50, Math.max(10, deadline - Date.now())));
  }
}
