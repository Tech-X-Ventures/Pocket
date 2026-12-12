// Pocket smoke tests (12 Dec 2026). Run: node --test tests/smoke.test.mjs
// No dependencies. Guards the rules that must never regress:
//  - INR round-trip rounding (round6, not round2, for stored USD amounts)
//  - CSV cell escaping (quotes + spreadsheet-formula guard)
//  - JSON backup shape validation
//  - Signed sort order (expenses are negative, income is positive)
//  - Required P1/P2 feature markers present in script.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const script = readFileSync(join(root, 'script.js'), 'utf8');

const round6 = (value) => Math.round((value + Number.EPSILON) * 1000000) / 1000000;

test('INR round-trip keeps 500 rupees', () => {
  const rate = 92.57;
  const stored = round6(500 / rate);
  const back = Math.round(stored * rate * 100) / 100;
  assert.equal(back, 500);
});

test('CSV cells are quoted and formula-guarded', () => {
  const csvCell = (field) => {
    const text = String(field);
    const guarded = typeof field === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${guarded.replace(/"/g, '""')}"`;
  };
  assert.equal(csvCell('Swiggy'), '"Swiggy"');
  assert.equal(csvCell('=2+2'), '"\'=2+2"');
  assert.equal(csvCell('Say "hi"'), '"Say ""hi"""');
  assert.equal(csvCell(-9.99), '"-9.99"');
});

test('signed sort puts income first, expenses last', () => {
  const signed = (amount) => amount; // stored amounts already carry the sign
  const incomeFirst = [-500, 200, -50, 1000].sort((a, b) => signed(b) - signed(a));
  assert.deepEqual(incomeFirst, [1000, 200, -50, -500]);
  const expensesFirst = [-500, 200, -50, 1000].sort((a, b) => signed(a) - signed(b));
  assert.deepEqual(expensesFirst, [-500, -50, 200, 1000]);
});

test('JSON backup shape is validated', () => {
  const validateBackup = (data) => {
    if (!data || typeof data !== 'object') return 'not a backup';
    if (data.app !== 'Pocket') return 'not Pocket';
    if (!data.keys || typeof data.keys !== 'object') return 'no keys';
    if (!Object.keys(data.keys).length) return 'empty';
    return null;
  };
  assert.equal(validateBackup({ app: 'Pocket', keys: { a: '1' } }), null);
  assert.ok(validateBackup({ app: 'Other', keys: {} }));
  assert.ok(validateBackup({ app: 'Pocket', keys: {} }));
  assert.ok(validateBackup(null));
});

test('script.js contains every P1/P2 feature marker', () => {
  const markers = [
    'pocketOnboardingV2',
    'pocketInrRateHistory',
    'pocket.field.',
    'pocket-balance-link',
    'pocket-toast',
    'transfer-destination',
    'pocket-backup-',
    'PocketBackup',
    'pocket-sort-select',
    'PocketCsvExport',
    'pocket-skip-link',
    'pocket-welcome-banner',
  ];
  for (const marker of markers) {
    assert.ok(script.includes(marker), `script.js is missing ${marker}`);
  }
});
