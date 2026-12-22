// Embedded in standalone exports too. Keep this module dependency-free.
export function choicePort(count, hits, total, available) {
  if (!count) return { handle: 'next', exact: false };
  const exact = hits === count && total === count;
  // "All correct" requires an exact set. Selecting everything must never
  // earn its award. Keep the existing partial counts for incomplete sets.
  const counted = 'correct-' + (hits === count && !exact ? 0 : hits);
  const legacy = exact ? 'correct' : 'incorrect';
  // Old quizzes use an exact-set check. A counted edge takes precedence
  // only for the count it actually covers.
  const handle = available.includes(counted) || !available.includes(legacy) ? counted : legacy;
  return { handle, exact };
}

export function choiceHandle(data, selection, available) {
  const correct = new Set(Array.isArray(data.correctOptions) ? data.correctOptions.map(String) : []);
  const values = new Set([...selection].map(String));
  const hits = [...values].filter(id => correct.has(id)).length;
  return choicePort(correct.size, hits, values.size, available);
}
