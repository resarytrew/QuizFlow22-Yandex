// Included verbatim in custom HTML players. No imports or browser globals.
export function evaluateCondition(data, state) {
  const actual = data.variable === 'score' || !data.variable
    ? state.score : state.variables[data.variable];
  const expected = data.conditionValue ?? data.value;
  const a = Number(actual);
  const b = Number(expected);
  const numeric = Number.isFinite(a) && Number.isFinite(b);

  switch (data.operator) {
    case 'eq':
    case '==': return numeric ? a === b : String(actual) === String(expected);
    case 'neq':
    case '!=': return numeric ? a !== b : String(actual) !== String(expected);
    case 'gt':
    case '>': return numeric && a > b;
    case 'lt':
    case '<': return numeric && a < b;
    case 'gte':
    case '>=': return numeric && a >= b;
    case 'lte':
    case '<=': return numeric && a <= b;
    case 'contains': return String(actual).includes(String(expected));
    default: return false;
  }
}

export function nextScore(current, operation, value) {
  const amount = Number(value) || 0;
  const raw = operation === 'set' ? amount : operation === 'subtract' ? current - amount
    : operation === 'multiply' ? current * amount : current + amount;
  return Number.isNaN(raw) ? current : Math.max(0, Math.min(1000000, Math.round(raw)));
}

// Apply only after checking the destination. 'score' is the same counter
// that conditions, the HUD, reports and explicit score nodes read.
export function applyBranchEffects(edge, state) {
  const effects = edge.data?.effects;
  if (!Array.isArray(effects)) return;
  for (const effect of effects) {
    const name = effect?.variableName;
    if (!name || typeof name !== 'string' || ['__proto__','prototype','constructor'].includes(name)) continue;
    const number = Number.parseFloat(String(effect.value));
    if (name === 'score') {
      if (Number.isFinite(number) && ['set','add','subtract','multiply'].includes(effect.op))
        state.score = nextScore(state.score, effect.op, number);
      continue;
    }
    const previous = Number.parseFloat(String(state.variables[name] ?? 0)) || 0;
    let value;
    if (effect.op === 'set') value = Number.isFinite(number) ? number : effect.value;
    else if (!Number.isFinite(number)) continue;
    else if (effect.op === 'add') value = previous + number;
    else if (effect.op === 'subtract') value = previous - number;
    else if (effect.op === 'multiply') value = previous * number;
    else continue;
    if (typeof value === 'string' || Number.isFinite(value)) {
      state.variables[name] = value;
    }
  }
}

// An explicit set of answers uses exact matches. For a keyword the
// editor promises a case-insensitive substring match.
export function textAnswerMatches(data, input) {
  const actual = input.trim().toLowerCase();
  if (!actual) return false;
  const accepted = Array.isArray(data.acceptedAnswers)
    ? data.acceptedAnswers.filter(item => typeof item === 'string' || typeof item === 'number')
      .map(item => String(item).trim().toLowerCase()).filter(Boolean) : [];
  if (accepted.length) return accepted.includes(actual);
  const keyword = String(data.keyword ?? '').trim().toLowerCase();
  return !!keyword && actual.includes(keyword);
}
