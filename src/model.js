export const partyFields = [
  ['name', 'M/s Name', { required: true, max: 100, full: true }],
  ['address', 'Full address', { max: 320, full: true, area: true }],
  ['city', 'City'], ['state', 'State'], ['pin', 'PIN code', { inputMode: 'numeric', max: 10 }],
  ['contact', 'Contact person'], ['mobile', 'Mobile number', { inputMode: 'tel', max: 20 }],
  ['gstin', 'GSTIN', { upper: true, max: 15 }],
];

export const charges = [
  ['freight', 'Freight'], ['fov', 'F.O.V.'], ['handling', 'Handling charges'],
  ['docketCharge', 'Docket charges'], ['codCharge', 'COD/DOD'], ['fuel', 'Fuel surcharges'],
  ['oda', 'O.D.A. charges'],
];

export const conditions = [
  ['nonNegotiable', 'This is a non-negotiable way bill'],
  ['standardConditions', 'Standard conditions of carriage apply'],
  ['limitedLiability', 'Liability limited to Rs. 1,000 only'],
  ['carrierAct', 'We carry under the Carriers Act'],
];
export const modes = ['PAID', 'TO PAY', 'TBB', 'COD / DOD'];
export const parties = ['Transport', 'Consignor', 'Consignee'];

export function goodsText(record) {
  if (Object.hasOwn(record, 'billTotal')) return { description: 'As Per Bill', instructions: record.instructions?.trim() || '' };
  const count = record.packages?.trim();
  const packing = record.packageType?.trim();
  const weight = record.actualWeight?.trim();
  const description = record.description?.trim() || [
    count && count + (count === '1' ? ' package' : ' packages'), packing && 'Packing: ' + packing,
    weight && 'Actual weight: ' + weight + (/^\d+(?:\.\d+)?$/.test(weight) ? ' kg' : ''),
  ].filter(Boolean).join('\n');
  const goods = [record.description, packing].filter(Boolean).join(' ');
  let handling = '';
  if (/\b(?:glass|fragile|ceramic|ceramics)\b/i.test(goods)) handling = 'Fragile. Handle with care.';
  else if (/\b(?:cartons?|cardboard|paper)\b/i.test(goods)) handling = 'Keep dry. Handle with care.';
  else if (/\bpallets?\b/i.test(goods)) handling = 'Keep load secured in transit.';
  else if (description) handling = 'Handle with care.';
  return { description, instructions: record.instructions?.trim() || handling };
}
export const companyDefaults = {
  name: '', logo: '', signature: '', gstin: '', pan: '', address: '', email: '', mobile1: '', mobile2: '', mobile3: '',
  tagline: '', heading: '', start: '0001',
  terms: 'The consignee agrees to receive the goods against the consignee copy and pay the freight and other applicable charges at the time of delivery, as agreed.',
};

export function companyForBilty(saved, current) {
  if (!saved) return current;
  return { ...saved, signature: saved.signature || current.signature };
}

export function today() {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function reportRange(period, end = today()) {
  const [year, month, day] = end.split('-').map(Number);
  let start = new Date(Date.UTC(year, month - 1, day));
  if (period === '1 week') start.setUTCDate(start.getUTCDate() - 6);
  const months = { '1 month': 1, '6 months': 6, '1 year': 12 }[period];
  if (months) {
    const targetMonth = month - 1 - months;
    const lastDay = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
    start = new Date(Date.UTC(year, targetMonth, Math.min(day, lastDay) + 1));
  }
  return { start: start.toISOString().slice(0, 10), end };
}

export function dateLabel(date) {
  const [year, month, day] = String(date || '').split('-');
  return day ? [day, month, year].join('/') : '';
}

export function displayDate(date) {
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(date + 'T00:00:00'));
}

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const money = paise => currency.format(paise / 100);
export const fileName = docket => 'Bilty_' + docket.replace(/[^a-z0-9_-]/gi, '_') + '.pdf';
export const docketKey = docket => /^\d+$/.test(docket) ? docket.replace(/^0+(?=\d)/, '') : docket.toUpperCase();

export function nextDocket(state) {
  const start = state.settings.start;
  return String(Math.max(Number(start), state.counter + 1)).padStart(start.length, '0');
}

const textKeys = [
  'date', 'docket', 'from', 'to', 'packages', 'packageType', 'actualWeight', 'chargeable', 'description',
  'insuranceCompany', 'policyNumber', 'insuranceDate', 'insuranceValue', 'invoice', 'size', 'invoiceValue',
  'taxPaidBy', 'truck', 'selection', 'tin', 'waybill', 'mode', 'codAmount', 'freight', 'fov', 'handling',
  'docketCharge', 'codCharge', 'fuel', 'oda', 'tax', 'billTotal', 'instructions', 'receiver', 'receivedDate', 'receivedTime',
];
const emptyParty = Object.fromEntries(partyFields.map(([key]) => [key, '']));

export function blankRecord(state) {
  return {
    ...Object.fromEntries(textKeys.map(key => [key, ''])),
    date: today(), docket: nextDocket(state), consignor: { ...emptyParty }, consignee: { ...emptyParty },
    billTotal: '',
    ...Object.fromEntries(conditions.map(([key]) => [key, false])), goodCondition: false,
  };
}

export const moneyPattern = /^\d{0,9}(\.\d{0,2})?$/;

export function toPaise(value) {
  if (value && !moneyPattern.test(value)) return 0;
  const [rupees, fraction = ''] = String(value || '').split('.');
  return Number(rupees || 0) * 100 + Number(fraction.padEnd(2, '0'));
}

export function totals(record) {
  if (Object.hasOwn(record, 'billTotal')) {
    const total = toPaise(record.billTotal);
    return { subtotal: total, total, words: amountWords(total) };
  }
  const subtotal = charges.reduce((sum, [key]) => sum + toPaise(record[key]), 0);
  const total = subtotal + toPaise(record.tax);
  return { subtotal, total, words: amountWords(total) };
}

const teens = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function words(number) {
  if (number < 20) return teens[number];
  if (number < 100) return tens[Math.floor(number / 10)] + (number % 10 ? ' ' + teens[number % 10] : '');
  for (const [scale, unit] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']]) {
    if (number >= scale) return words(Math.floor(number / scale)) + ' ' + unit + (number % scale ? ' ' + words(number % scale) : '');
  }
}

export function amountWords(paise) {
  const fraction = paise % 100;
  return 'Rupees ' + words(Math.floor(paise / 100)) + (fraction ? ' and ' + words(fraction) + ' Paise' : '') + ' Only';
}

export const initialState = { settings: companyDefaults, records: [], drafts: {}, counter: 0 };
const storageKey = 'transport-bilty-maker.v1';
export const isAndroid = Boolean(window.BiltyAndroid);

export function loadState() {
  const raw = isAndroid ? window.BiltyAndroid.readState() : window.localStorage.getItem(storageKey);
  if (raw === null || raw === '') return initialState;
  const parsed = JSON.parse(raw);
  if (!parsed.settings || !Array.isArray(parsed.records)) throw Error('Saved data could not be opened.');
  return { ...initialState, ...parsed, settings: { ...companyDefaults, ...parsed.settings } };
}

export function persist(state) {
  const raw = JSON.stringify(state);
  if (!isAndroid) {
    window.localStorage.setItem(storageKey, raw);
  } else {
    const error = window.BiltyAndroid.writeState(raw);
    if (error) throw Error(error);
  }
}

export function recordErrors(record) {
  const errors = {};
  for (const [key, label] of [['date', 'date'], ['docket', 'docket number'], ['from', 'origin'], ['to', 'destination']]) {
    if (!record[key]?.trim()) errors[key] = 'Enter the ' + label + '.';
  }
  for (const side of ['consignor', 'consignee']) {
    if (!record[side]?.name?.trim()) errors[side + '.name'] = 'Enter the ' + side + ' name.';
    if (record[side]?.gstin && !/^[0-9A-Z]{15}$/.test(record[side].gstin)) errors[side + '.gstin'] = 'Enter a 15-character GSTIN.';
  }
  if (record.docket && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/.test(record.docket)) {
    errors.docket = 'Use up to 24 letters, numbers, hyphens or underscores.';
  }
  for (const [key] of [...charges, ['tax'], ['billTotal'], ['codAmount'], ['invoiceValue'], ['insuranceValue']]) {
    if (!moneyPattern.test(record[key] || '')) errors[key] = 'Use up to 9 digits and 2 decimal places.';
  }
  for (const key of ['date', 'receivedDate', 'insuranceDate']) {
    if (record[key] && !validDate(record[key])) errors[key] = 'Enter a valid date.';
  }
  return errors;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function companyErrors(settings) {
  const errors = {};
  if (!settings.name.trim()) errors.name = 'Enter your company name.';
  if (settings.gstin && !/^[0-9A-Z]{15}$/.test(settings.gstin)) errors.gstin = 'Enter a 15-character GSTIN.';
  if (settings.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(settings.pan)) errors.pan = 'Enter a valid 10-character PAN.';
  if (!/^\d{1,14}$/.test(settings.start) || Number(settings.start) < 1) errors.start = 'Enter a starting number from 1 to 99999999999999.';
  if (settings.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.email)) errors.email = 'Enter a valid email address.';
  return errors;
}

function settingsFromBackup(value) {
  if (!value || typeof value !== 'object' || typeof value.name !== 'string') throw Error('Company settings are incomplete.');
  const settings = { ...companyDefaults };
  const imageData = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
  for (const key of Object.keys(settings)) {
    if (typeof value[key] !== 'string') continue;
    if (key === 'logo' || key === 'signature') {
      if (value[key] && (value[key].length > 500000 || !imageData.test(value[key]))) throw Error('Backup ' + key + ' image is invalid.');
      settings[key] = value[key];
    } else {
      settings[key] = value[key].slice(0, 3000);
    }
  }
  if (!/^\d{1,14}$/.test(settings.start) || Number(settings.start) < 1) throw Error('Backup docket settings are invalid.');
  return settings;
}

function recordFromBackup(value, defaults) {
  if (!value || typeof value !== 'object' || !value.consignor || !value.consignee ||
    !/^[\w-]{1,64}$/.test(value.id || '')) throw Error('The backup contains an invalid record.');
  const record = { ...defaults, id: value.id };
  for (const key of textKeys) record[key] = typeof value[key] === 'string' ? value[key].slice(0, 3000) : '';
  if (!Object.hasOwn(value, 'billTotal')) delete record.billTotal;
  for (const side of ['consignor', 'consignee']) {
    record[side] = Object.fromEntries(partyFields.map(([key]) => [key, typeof value[side][key] === 'string' ? value[side][key].slice(0, 1000) : '']));
  }
  for (const key of [...conditions.map(([key]) => key), 'goodCondition']) record[key] = value[key] === true;
  if (Object.keys(recordErrors(record)).length || (record.mode && !modes.includes(record.mode))) {
    throw Error('The backup contains an invalid bilty.');
  }
  record.company = settingsFromBackup(value.company);
  return record;
}

export function readBackup(raw, state) {
  let backup;
  try { backup = JSON.parse(raw); } catch { throw Error('Choose a valid Transport Bilty Maker JSON backup.'); }
  if (backup?.format !== storageKey || !Array.isArray(backup.records) ||
      !Number.isSafeInteger(backup.counter) || backup.counter < 0) throw Error('This file is not a supported bilty backup.');
  const settings = settingsFromBackup(backup.settings);
  const defaults = blankRecord(state);
  const records = backup.records.map(item => recordFromBackup(item, defaults));
  const keys = new Set();
  const ids = new Set();
  let counter = backup.counter;
  for (const record of records) {
    const key = docketKey(record.docket);
    if (keys.has(key) || ids.has(record.id)) throw Error('The backup contains duplicate bilties.');
    keys.add(key);
    ids.add(record.id);
    if (/^\d{1,14}$/.test(record.docket)) counter = Math.max(counter, Number(record.docket));
  }
  return { settings, records, counter };
}

export function exportBackup(state) {
  return JSON.stringify({ format: storageKey, exportedAt: new Date().toISOString(), settings: state.settings, records: state.records, counter: state.counter }, null, 2);
}
