const RUSSIAN_LAYOUT = "йцукенгшщзхъфывапролджэячсмитьбю";
const LATIN_LAYOUT = "qwertyuiop[]asdfghjkl;'zxcvbnm,.";
const LATIN_KEY = new Map([...RUSSIAN_LAYOUT].map((letter, index) => [letter, LATIN_LAYOUT[index]]));

export function latinFromRussianLayout(text) {
  return [...text].map((letter) => LATIN_KEY.get(letter) ?? letter).join("");
}

export const hasCyrillic = (text) => /[а-яё]/.test(text);

export const foldCyrillic = (text) => text.replaceAll("ё", "е");

/**
 * @param {string} query lowercase and trimmed
 * @param {readonly string[] | undefined} aliases
 * @param {(latinQuery: string) => boolean} matchesLatin
 */
export function cyrillicQueryMatches(query, aliases, matchesLatin) {
  if (!hasCyrillic(query)) return false;
  const folded = foldCyrillic(query);
  return (
    Boolean(aliases?.some((alias) => foldCyrillic(alias).startsWith(folded))) ||
    matchesLatin(latinFromRussianLayout(query))
  );
}
