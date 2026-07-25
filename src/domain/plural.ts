/** CLDR plural categories used by the app's three languages. */
export type PluralCategory = 'one' | 'few' | 'many' | 'other';

/**
 * Which plural form a count takes in `lang`.
 *
 * Russian needs three forms (1 задача / 2 задачи / 5 задач) and picking them by
 * `n === 1` — as string interpolation alone would — is wrong for 21, 22, 111…
 * English has one/other; Japanese has no grammatical number at all.
 *
 * Only integers are categorised: fractional counts are `other` in every locale
 * we support, and the app never renders a fractional item count anyway.
 */
export function pluralCategory(lang: 'en' | 'ru' | 'ja', count: number): PluralCategory {
  if (!Number.isFinite(count)) return 'other';
  if (lang === 'ja') return 'other';

  const n = Math.abs(count);
  if (!Number.isInteger(n)) return 'other';

  if (lang === 'en') return n === 1 ? 'one' : 'other';

  // Russian: mod-100 exceptions (11–14) override the mod-10 rule.
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'one';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
  return 'many';
}

/**
 * Resolve a plural key to the concrete dictionary key to look up.
 *
 * Dictionaries declare `key.one` / `key.few` / `key.many` / `key.other`. A
 * language that lacks a form (English has no `few`) falls back down the chain
 * to `other`, so a dictionary only has to spell out the forms it actually uses.
 */
export function pluralKey(
  lang: 'en' | 'ru' | 'ja',
  key: string,
  count: number,
  has: (candidate: string) => boolean,
): string {
  const category = pluralCategory(lang, count);
  const chain: PluralCategory[] = category === 'one' ? ['one', 'other']
    : category === 'few' ? ['few', 'many', 'other']
    : category === 'many' ? ['many', 'few', 'other']
    : ['other'];
  for (const candidate of chain) {
    const full = `${key}.${candidate}`;
    if (has(full)) return full;
  }
  return `${key}.other`;
}
