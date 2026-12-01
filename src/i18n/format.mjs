const pluralRules = new Map();

function pluralCategory(locale, count) {
  if (!pluralRules.has(locale)) pluralRules.set(locale, new Intl.PluralRules(locale));
  return pluralRules.get(locale).select(count);
}

/**
 * @param {string} locale
 * @param {string | Record<string, string>} message
 * @param {Record<string, string | number>} [vars]
 */
export function formatMessage(locale, message, vars = {}) {
  const template =
    typeof message === "string"
      ? message
      : (message[pluralCategory(locale, Number(vars.count ?? 0))] ?? message.other ?? "");
  return template.replace(/\{(\w+)\}/g, (slot, name) => (name in vars ? String(vars[name]) : slot));
}

/**
 * @param {string} text
 */
export function splitAccent(text) {
  const start = text.indexOf("[");
  const end = text.indexOf("]", start);
  if (start < 0 || end < 0) return { before: text, accent: "", after: "" };
  return { before: text.slice(0, start), accent: text.slice(start + 1, end), after: text.slice(end + 1) };
}

export function formatNumber(locale, value) {
  return new Intl.NumberFormat(locale === "ru" ? "ru-RU" : "en-US").format(value);
}
