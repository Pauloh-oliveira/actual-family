export type ResponsibleKey =
  | 'paulo'
  | 'thayane'
  | 'casal'
  | 'sem-classificacao';

/**
 * Tags written into a transaction's `notes` field. `sem-classificacao` is
 * deliberately absent: it is a derived state, never stored.
 */
export const RESPONSIBLE_TAGS = {
  paulo: 'resp-paulo',
  thayane: 'resp-thayane',
  casal: 'resp-casal',
} as const;

export const RESPONSIBLE_KEYS: ReadonlyArray<ResponsibleKey> = [
  'paulo',
  'thayane',
  'casal',
  'sem-classificacao',
];

/**
 * Same delimiter and escaping rules as `renameTagInNotes`
 * (`loot-core/src/shared/tags.ts`): a tag ends at whitespace, at another `#`,
 * or at end of string, and a doubled `##` escapes it. Matching is case
 * sensitive, like tag identity everywhere else in Actual.
 */
export function hasTag(notes: string | null | undefined, tag: string): boolean {
  if (!notes) {
    return false;
  }
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<!#)#${escaped}(?=[\\s#]|$)`).test(notes);
}

/**
 * Precedence: an explicit `#resp-casal` *or* both individual tags means the
 * expense is shared. Anything without a tag is `sem-classificacao` — we never
 * assume `casal` by omission, because that would silently invent a split.
 */
export function classifyResponsible(
  notes: string | null | undefined,
): ResponsibleKey {
  const paulo = hasTag(notes, RESPONSIBLE_TAGS.paulo);
  const thayane = hasTag(notes, RESPONSIBLE_TAGS.thayane);

  if (hasTag(notes, RESPONSIBLE_TAGS.casal) || (paulo && thayane)) {
    return 'casal';
  }
  if (paulo) {
    return 'paulo';
  }
  if (thayane) {
    return 'thayane';
  }
  return 'sem-classificacao';
}

/** Sums signed amounts per bucket. Buckets with no rows return 0, not undefined. */
export function summarizeResponsibility(
  rows: ReadonlyArray<{ amount: number; notes: string | null }>,
): Record<ResponsibleKey, number> {
  const totals: Record<ResponsibleKey, number> = {
    paulo: 0,
    thayane: 0,
    casal: 0,
    'sem-classificacao': 0,
  };

  for (const row of rows) {
    totals[classifyResponsible(row.notes)] += row.amount;
  }

  return totals;
}
