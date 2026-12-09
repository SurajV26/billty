const reusableFields = ['from', 'to', 'truck', 'packageType', 'description', 'mode'];
const suggestedFields = ['from', 'to', 'truck', 'packageType', 'description', 'insuranceCompany', 'instructions'];
const sides = ['consignor', 'consignee'];

export const packageExamples = ['Carton', 'Bag', 'Wooden crate', 'Pallet', 'Loose'];
const normalize = value => (value || '').trim().toLowerCase();
const isFilled = value => Boolean(value?.trim());

export function buildSuggestions(records) {
  const fields = Object.fromEntries(suggestedFields.map(key => [key, new Map()]));
  const parties = Object.fromEntries(sides.map(side => [side, new Map()]));

  for (const record of records) {
    for (const key of suggestedFields) {
      const value = record[key];
      const normalized = normalize(value);
      if (normalized && !fields[key].has(normalized)) fields[key].set(normalized, value);
    }
    for (const side of sides) {
      const party = record[side];
      if (!party?.name) continue;
      const identity = [party.name, party.gstin, party.city].map(normalize).join('|');
      if (!parties[side].has(identity)) parties[side].set(identity, party);
    }
  }

  return {
    fields: Object.fromEntries(suggestedFields.map(key => [key, Array.from(fields[key].values())])),
    parties: Object.fromEntries(sides.map(side => [side, Array.from(parties[side].entries())])),
  };
}

export function matchingSuggestions(items, value) {
  const query = normalize(value);
  const prefix = [];
  const contains = [];
  for (const item of items) {
    const entry = typeof item === 'string' ? { value: item, label: item } : item;
    const normalized = normalize(entry.value);
    if (!entry.party && normalized === query) continue;
    const searchTerms = [normalized, ...(entry.aliases || []).map(normalize)];
    if (searchTerms.some(term => term.startsWith(query))) prefix.push(entry);
    else if (contains.length < 5 && searchTerms.some(term => term.includes(query))) contains.push(entry);
    if (prefix.length >= 5) break;
  }
  const selected = new Set();
  return [...prefix, ...contains].filter(entry => {
    const key = entry.key || normalize(entry.value);
    if (selected.has(key)) return false;
    selected.add(key);
    return true;
  }).slice(0, 5);
}

export function reuseDetails(record, saved) {
  const updates = {};
  for (const key of reusableFields) {
    if (!isFilled(record[key]) && isFilled(saved[key])) updates[key] = saved[key];
  }

  for (const side of sides) {
    const current = record[side];
    const previous = saved[side];
    if (!previous || !current) continue;
    const conflicts = ['name', 'gstin', 'city'].some(key =>
      isFilled(current[key]) && isFilled(previous[key]) && normalize(current[key]) !== normalize(previous[key]));
    if (conflicts) continue;
    const filled = Object.entries(previous).filter(([key, value]) => !isFilled(current[key]) && isFilled(value));
    if (filled.length) updates[side] = { ...current, ...Object.fromEntries(filled) };
  }
  return updates;
}
