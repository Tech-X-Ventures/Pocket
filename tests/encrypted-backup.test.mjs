// Pocket encrypted-backup tests (17 Dec 2026, security round 3).
// Run: node --test tests/encrypted-backup.test.mjs
// Extracts the real crypto + validation code from script.js (no copies),
// then checks: encrypt->decrypt round-trip, wrong password rejection,
// old plain backups still import, and the H3 key whitelist still rejects
// cross-product keys after decryption.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const script = readFileSync(join(root, 'script.js'), 'utf8').replace(/\r\n/g, '\n');

function extract(startMarker, endMarker) {
  const start = script.indexOf(startMarker);
  const end = script.indexOf(endMarker, start);
  assert.ok(start !== -1 && end !== -1, `markers not found: ${startMarker}`);
  return script.slice(start, end);
}

const cryptoCode = extract('  var ENCRYPTED_BACKUP_FORMAT', '  /* Pocket encrypted backup crypto:end */');
const validateCode = extract('  function validateBackup(data) {', '  function importBackupData(data) {');
const importCode = extract('  function importBackupData(data) {', '  function exportEncryptedBackup(password) {');

const store = new Map();
const sandbox = {
  crypto: globalThis.crypto,
  TextEncoder, TextDecoder, btoa, atob, console,
  localStorage: {
    setItem: (k, v) => store.set(k, String(v)),
    getItem: (k) => (store.has(k) ? store.get(k) : null),
  },
};
vm.createContext(sandbox);
vm.runInContext(
  cryptoCode + '\n' + validateCode + '\n' + importCode +
  '\nthis.api = { encryptBackupPayload, decryptBackupEnvelope, isEncryptedBackup,' +
  ' checkBackupPassword, validateBackup, importBackupData };',
  sandbox
);
const api = sandbox.api;

const payload = {
  app: 'Pocket', version: 1, exportedAt: '2026-12-17T00:00:00.000Z', keyCount: 2,
  keys: { 'fintech-dashboard-data': '{"balance":500}', 'pocket-theme': 'dark' },
};
const PASSWORD = 'Correct-Horse-42!';

test('encrypt -> decrypt round-trip restores the exact payload', async () => {
  const envelope = await api.encryptBackupPayload(payload, PASSWORD);
  assert.equal(envelope.app, 'Pocket');
  assert.equal(envelope.encrypted, true);
  assert.equal(envelope.version, 2);
  assert.equal(envelope.kdf.name, 'PBKDF2');
  assert.equal(envelope.kdf.hash, 'SHA-256');
  assert.ok(envelope.kdf.iterations >= 210000, 'PBKDF2 iterations below 210k');
  assert.equal(envelope.cipher.name, 'AES-GCM');
  assert.ok(!('keys' in envelope), 'envelope must not carry plain keys');
  assert.ok(!JSON.stringify(envelope).includes('fintech-dashboard-data'), 'key names leaked in envelope');
  assert.ok(api.isEncryptedBackup(envelope));
  const restored = await api.decryptBackupEnvelope(envelope, PASSWORD);
  // JSON compare: restored comes from the vm realm, so prototypes differ.
  assert.equal(JSON.stringify(restored), JSON.stringify(payload));
  assert.equal(api.validateBackup(restored), null);
});

test('salt and IV are random per export', async () => {
  const a = await api.encryptBackupPayload(payload, PASSWORD);
  const b = await api.encryptBackupPayload(payload, PASSWORD);
  assert.notEqual(a.kdf.salt, b.kdf.salt);
  assert.notEqual(a.cipher.iv, b.cipher.iv);
  assert.notEqual(a.data, b.data);
});

test('wrong password is rejected with a clear error', async () => {
  const envelope = await api.encryptBackupPayload(payload, PASSWORD);
  await assert.rejects(
    () => api.decryptBackupEnvelope(envelope, 'Wrong-Horse-42!'),
    /Wrong password/
  );
});

test('tampered ciphertext is rejected', async () => {
  const envelope = await api.encryptBackupPayload(payload, PASSWORD);
  const bytes = Buffer.from(envelope.data, 'base64');
  bytes[0] ^= 0xff;
  envelope.data = bytes.toString('base64');
  await assert.rejects(() => api.decryptBackupEnvelope(envelope, PASSWORD), /Wrong password|damaged/);
});

test('old plain backup still imports', () => {
  store.clear();
  assert.equal(api.isEncryptedBackup(payload), false);
  const result = api.importBackupData(JSON.parse(JSON.stringify(payload)));
  assert.equal(result.ok, true);
  assert.equal(store.get('fintech-dashboard-data'), '{"balance":500}');
  assert.equal(store.get('pocket-theme'), 'dark');
});

test('cross-product keys are rejected, plain and after decryption', async () => {
  const evil = {
    app: 'Pocket', version: 1, exportedAt: payload.exportedAt, keyCount: 1,
    keys: { 'codevault-snippets': '[]' },
  };
  assert.match(api.validateBackup(evil), /does not belong to Pocket/);
  assert.equal(api.importBackupData(evil).ok, false);
  const envelope = await api.encryptBackupPayload(evil, PASSWORD);
  const decrypted = await api.decryptBackupEnvelope(envelope, PASSWORD);
  assert.match(api.validateBackup(decrypted), /does not belong to Pocket/);
  assert.equal(api.importBackupData(decrypted).ok, false);
  assert.equal(store.has('codevault-snippets'), false);
});

test('weak passwords are blocked or warned about', () => {
  assert.equal(api.checkBackupPassword('short').ok, false);
  assert.equal(api.checkBackupPassword('').ok, false);
  const weak = api.checkBackupPassword('password1');
  assert.equal(weak.ok, true);
  assert.ok(weak.warning, 'weak password should warn');
  const strong = api.checkBackupPassword(PASSWORD);
  assert.equal(strong.ok, true);
  assert.equal(strong.warning, undefined);
});

test('unsupported envelope settings are rejected before decrypting', async () => {
  const envelope = await api.encryptBackupPayload(payload, PASSWORD);
  envelope.kdf.iterations = 1000;
  await assert.rejects(() => api.decryptBackupEnvelope(envelope, PASSWORD), /unsupported|damaged/);
});
