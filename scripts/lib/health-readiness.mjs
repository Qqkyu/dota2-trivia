export async function readHealthWithDeadline(url, timeoutMs = 2000) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new DOMException("Health request timed out", "TimeoutError");
      controller.abort(error);
      reject(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      (async () => {
        const response = await fetch(url, { signal: controller.signal });
        return { ok: response.ok, health: await response.json() };
      })(),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
