// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVATAR_PALETTE,
  DEFAULT_DEVICE_NAME,
  FREE_FILE_LIMIT_BYTES,
  INDEX_CAPTION_PREFIX,
  PREMIUM_FILE_LIMIT_BYTES,
  TELEGRAM_ERROR_CODES,
  avatarColorFor,
  buildAccountInfo,
  buildIndexCaption,
  buildQrLoginUrl,
  fileLimitBytes,
  idToString,
  initialsFor,
  longToNumber,
  mapTelegramError,
  maskChannelId,
  maskPhone,
  normalizeDeviceName,
  normalizePhone,
  normalizeTestDataCenter,
  parseIndexCaption,
  scrubForLog,
  testAccountSignUpAllowed,
  testDataCenterFromEnv,
} from '../../src/main/services/telegram/helpers';

// ---------------------------------------------------------------------------
// Phone masking / normalisation
// ---------------------------------------------------------------------------

test('maskPhone hides most digits and never echoes the full number', () => {
  const full = '+39 312 345 6712';
  const masked = maskPhone(full);
  assert.ok(masked.startsWith('+39'), masked);
  assert.ok(masked.includes('•'), masked);
  assert.ok(masked.endsWith('6712'), masked);
  assert.ok(!masked.replace(/\D/g, '').includes('393123456712'), 'full digit sequence leaked');
  assert.ok(maskPhone('+393123456712').replace(/\D/g, '').length < 12);
  assert.equal(maskPhone(null), '');
  assert.equal(maskPhone(''), '');
  assert.equal(maskPhone('nonsense'), '');
});

test('maskPhone hides almost everything for short numbers', () => {
  const masked = maskPhone('+3912');
  assert.ok(masked.includes('•'), masked);
  assert.ok(!masked.includes('3912'), masked);
  assert.equal(masked.replace(/\D/g, '').length, 2);
});

test('normalizePhone accepts common formats and rejects garbage', () => {
  assert.equal(normalizePhone('+39 312 345 6712'), '+393123456712');
  assert.equal(normalizePhone('0039 312 345 6712'), '+393123456712');
  assert.equal(normalizePhone(' +39 (312) 345-6712 '), '+393123456712');
  assert.equal(normalizePhone('abc'), null);
  assert.equal(normalizePhone('123'), null);
  assert.equal(normalizePhone(''), null);
  assert.equal(normalizePhone('+0123456788'), null);
  assert.equal(normalizePhone('+3912345678901234567'), null);
});

// ---------------------------------------------------------------------------
// Error mapping
// ---------------------------------------------------------------------------

test('mapTelegramError maps auth RPC errors to stable codes', () => {
  const cases: Array<[unknown, string]> = [
    [{ errorMessage: 'PHONE_NUMBER_INVALID', code: 400 }, TELEGRAM_ERROR_CODES.phoneInvalid],
    [{ errorMessage: 'PHONE_NUMBER_BANNED', code: 400 }, TELEGRAM_ERROR_CODES.phoneInvalid],
    [{ errorMessage: 'PHONE_CODE_INVALID', code: 400 }, TELEGRAM_ERROR_CODES.codeInvalid],
    [{ errorMessage: 'PHONE_CODE_EXPIRED', code: 400 }, TELEGRAM_ERROR_CODES.codeExpired],
    [{ errorMessage: 'PASSWORD_HASH_INVALID', code: 400 }, TELEGRAM_ERROR_CODES.passwordInvalid],
    [{ errorMessage: 'SESSION_PASSWORD_NEEDED', code: 401 }, TELEGRAM_ERROR_CODES.passwordNeeded],
    [{ errorMessage: 'API_ID_INVALID', code: 400 }, TELEGRAM_ERROR_CODES.apiInvalid],
    [{ errorMessage: 'API_ID_PUBLISHED_FLOOD', code: 400 }, TELEGRAM_ERROR_CODES.apiInvalid],
    [{ errorMessage: 'AUTH_KEY_UNREGISTERED', code: 401 }, TELEGRAM_ERROR_CODES.sessionExpired],
    [{ errorMessage: 'SESSION_REVOKED', code: 401 }, TELEGRAM_ERROR_CODES.sessionExpired],
    [{ errorMessage: 'SOMETHING_NEW', code: 400 }, TELEGRAM_ERROR_CODES.unknown],
  ];
  for (const [error, code] of cases) {
    assert.equal(mapTelegramError(error).code, code, JSON.stringify(error));
  }
});

test('mapTelegramError extracts flood wait seconds from RPC text and typed errors', () => {
  const rpc = mapTelegramError({ errorMessage: 'FLOOD_WAIT_42', code: 420 });
  assert.equal(rpc.code, TELEGRAM_ERROR_CODES.floodWait);
  assert.equal(rpc.floodWaitSeconds, 42);

  // GramJS' FloodWaitError carries `seconds` and a human readable errorMessage.
  const typed = mapTelegramError({ errorMessage: 'A wait of 17 seconds is required', code: 420, seconds: 17 });
  assert.equal(typed.code, TELEGRAM_ERROR_CODES.floodWait);
  assert.equal(typed.floodWaitSeconds, 17);

  // The plain Error has no `errorMessage`: the JS message is used instead.
  const plain = mapTelegramError(new Error('FLOOD_WAIT_5'));
  assert.equal(plain.floodWaitSeconds, 5);

  assert.equal(mapTelegramError({ errorMessage: 'PHONE_NUMBER_INVALID', code: 400 }).floodWaitSeconds, null);
});

test('mapTelegramError classifies network failures without leaking digits', () => {
  const refused = Object.assign(new Error('connect ECONNREFUSED 149.154.167.51:443'), { code: 'ECONNREFUSED' });
  const info = mapTelegramError(refused);
  assert.equal(info.code, TELEGRAM_ERROR_CODES.network);
  assert.ok(info.detail);

  const disconnected = mapTelegramError(new Error('Cannot send requests while disconnected. Please reconnect.'));
  assert.equal(disconnected.code, TELEGRAM_ERROR_CODES.network);

  const timeout = Object.assign(new Error('operation timed out'), { name: 'TimeoutError' });
  assert.equal(mapTelegramError(timeout).code, TELEGRAM_ERROR_CODES.network);
});

// ---------------------------------------------------------------------------
// Index captions
// ---------------------------------------------------------------------------

test('index captions round-trip through build/parse', () => {
  const caption = buildIndexCaption(7, 'device-01', 1_700_000_000_123);
  assert.ok(caption.startsWith(INDEX_CAPTION_PREFIX));
  const parsed = parseIndexCaption(caption);
  assert.deepEqual(parsed, { generation: 7, deviceId: 'device-01', updatedAt: 1_700_000_000_123 });
});

test('index caption builder sanitises the device id', () => {
  const caption = buildIndexCaption(2, 'desk:top\nsecond', 1_700_000_000_000);
  // No raw colon or newline from the device id may break the colon-delimited format.
  assert.equal(caption.split(':').length >= 4, true);
  const parsed = parseIndexCaption(caption);
  assert.ok(parsed);
  assert.ok(parsed.deviceId.length > 0);
  assert.ok(!parsed.deviceId.includes(':'));
  assert.ok(!parsed.deviceId.includes('\n'));
});

test('parseIndexCaption rejects non-index captions', () => {
  assert.equal(parseIndexCaption(null), null);
  assert.equal(parseIndexCaption(undefined), null);
  assert.equal(parseIndexCaption(''), null);
  assert.equal(parseIndexCaption('just a caption'), null);
  assert.equal(parseIndexCaption(`${INDEX_CAPTION_PREFIX}abc:device:123:`), null);
  assert.equal(parseIndexCaption(`${INDEX_CAPTION_PREFIX}-1:device:123:`), null);
  assert.equal(parseIndexCaption(`${INDEX_CAPTION_PREFIX}1::123:`), null);
  assert.equal(parseIndexCaption(`${INDEX_CAPTION_PREFIX}1:device:0:`), null);
});

// ---------------------------------------------------------------------------
// QR token URL
// ---------------------------------------------------------------------------

test('buildQrLoginUrl encodes the token as base64url and round-trips', () => {
  const token = Buffer.from([0, 1, 2, 3, 250, 251, 252, 255]);
  const url = buildQrLoginUrl(token);
  assert.ok(url.startsWith('tg://login?token='), url);
  const encoded = url.slice('tg://login?token='.length);
  assert.ok(!/[+/=]/.test(encoded), `base64url must not contain + / = : ${encoded}`);
  assert.deepEqual(Buffer.from(encoded, 'base64url'), token);
});

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

test('file limits follow the premium flag and stay below Telegram caps', () => {
  assert.equal(fileLimitBytes(true), PREMIUM_FILE_LIMIT_BYTES);
  assert.equal(fileLimitBytes(false), FREE_FILE_LIMIT_BYTES);
  assert.ok(FREE_FILE_LIMIT_BYTES < PREMIUM_FILE_LIMIT_BYTES);
  const gib = 1024 ** 3;
  assert.ok(FREE_FILE_LIMIT_BYTES < 2 * gib);
  assert.ok(PREMIUM_FILE_LIMIT_BYTES < 4 * gib);
  // Official limits are 2000 MiB / 4000 MiB.
  assert.ok(FREE_FILE_LIMIT_BYTES < 2000 * 1024 * 1024);
  assert.ok(PREMIUM_FILE_LIMIT_BYTES < 4000 * 1024 * 1024);
});

// ---------------------------------------------------------------------------
// Avatar colours / account info
// ---------------------------------------------------------------------------

test('avatar colours are deterministic and come from the curated palette', () => {
  assert.equal(avatarColorFor('123456789'), avatarColorFor('123456789'));
  assert.ok(AVATAR_PALETTE.includes(avatarColorFor('123456789')));
  assert.ok(AVATAR_PALETTE.includes(avatarColorFor('')));
  const colours = new Set<string>();
  for (let index = 0; index < 50; index++) colours.add(avatarColorFor(`account-${index}`));
  assert.ok(colours.size > 1, 'hash must spread ids over multiple colours');
});

test('initialsFor handles missing names and unicode', () => {
  assert.equal(initialsFor('Ada', 'Lovelace'), 'AL');
  assert.equal(initialsFor('Ada', null), 'A');
  assert.equal(initialsFor(null, null, 'Siderale Drive'), 'SD');
  assert.equal(initialsFor('è', 'ß'), 'ÈSS'.slice(0, 2));
  assert.equal(initialsFor(undefined, undefined, '😀'), '?');
});

test('buildAccountInfo masks the phone and derives display fields', () => {
  const account = buildAccountInfo({
    id: { toString: () => '700100200' },
    firstName: 'Ada',
    lastName: 'Lovelace',
    username: 'ada',
    phone: '+39 312 345 6712',
    premium: true,
  });
  assert.equal(account.id, '700100200');
  assert.equal(account.displayName, 'Ada Lovelace');
  assert.equal(account.username, 'ada');
  assert.equal(account.premium, true);
  assert.equal(account.initials, 'AL');
  assert.ok(AVATAR_PALETTE.includes(account.avatarColor));
  assert.ok(account.phoneMasked.includes('•'));
  assert.ok(!account.phoneMasked.replace(/\D/g, '').includes('393123456712'));
  assert.equal(account.lastName, 'Lovelace');
});

test('buildAccountInfo tolerates empty users', () => {
  const account = buildAccountInfo({ id: 42 });
  assert.equal(account.id, '42');
  assert.equal(account.displayName, 'Telegram user');
  assert.equal(account.username, null);
  assert.equal(account.premium, false);
  assert.equal(account.phoneMasked, '');
  assert.equal(account.initials, '?');
  assert.equal(buildAccountInfo({ id: 1, username: 'ada' }).initials, 'AD');
});

// ---------------------------------------------------------------------------
// Long conversion / id helpers
// ---------------------------------------------------------------------------

test('longToNumber converts the shapes GramJS may return', () => {
  assert.equal(longToNumber(12), 12);
  assert.equal(longToNumber(12n), 12);
  assert.equal(longToNumber('1234567890'), 1_234_567_890);
  assert.equal(longToNumber({ toJSNumber: () => 99 }), 99);
  assert.equal(longToNumber({ toString: () => '4242' }), 4242);
  assert.equal(longToNumber(null), 0);
  assert.equal(longToNumber(Number.POSITIVE_INFINITY), 0);
});

test('idToString handles big-integer-like and primitive ids', () => {
  assert.equal(idToString(7), '7');
  assert.equal(idToString(7n), '7');
  assert.equal(idToString('abc'), 'abc');
  assert.equal(idToString({ toString: () => '991122' }), '991122');
  assert.equal(idToString(null), '');
});

// ---------------------------------------------------------------------------
// Log redaction
// ---------------------------------------------------------------------------

test('scrubForLog removes phones, hashes, tokens and data URLs', () => {
  const session = 'A'.repeat(80);
  const line = `auth api_hash=abcdef0123456789abcdef0123456789 phone=+393123456712 session=${session} qr=data:image/png;base64,iVBORw0KGgo=`;
  const scrubbed = scrubForLog(line);
  assert.ok(!scrubbed.includes('393123456712'), scrubbed);
  assert.ok(!scrubbed.includes('abcdef0123456789abcdef0123456789'), scrubbed);
  assert.ok(!scrubbed.includes(session), scrubbed);
  assert.ok(!scrubbed.includes('iVBORw0KGgo'), scrubbed);
});

// ---------------------------------------------------------------------------
// Device name (Settings.deviceName -> GramJS deviceModel)
// ---------------------------------------------------------------------------

test('normalizeDeviceName produces a safe GramJS device model', () => {
  assert.equal(normalizeDeviceName(''), DEFAULT_DEVICE_NAME);
  assert.equal(normalizeDeviceName(null), DEFAULT_DEVICE_NAME);
  assert.equal(normalizeDeviceName('   '), DEFAULT_DEVICE_NAME);
  assert.equal(normalizeDeviceName('  My   Laptop  '), 'My Laptop');
  assert.equal(normalizeDeviceName('PC\nWith\tTabs'), 'PC With Tabs');
  assert.equal(normalizeDeviceName('x'.repeat(100)).length, 48);
  assert.ok(!normalizeDeviceName('a\u0000b\u0007c').includes('\u0000'));
  assert.equal(normalizeDeviceName('Siderale Drive'), 'Siderale Drive');
});

test('maskChannelId never logs the full channel id', () => {
  const masked = maskChannelId('-1001234567890');
  assert.ok(masked.includes('•'), masked);
  assert.ok(!masked.includes('1234567890'), masked);
  assert.equal(maskChannelId(''), '•••');
  assert.equal(maskChannelId('-1001').includes('•'), true);
});

test('test-account sign-up requires both explicit test-DC flags', () => {
  assert.equal(testAccountSignUpAllowed({}), false);
  assert.equal(testAccountSignUpAllowed({ SIDERALE_TELEGRAM_TEST_DC: '1' }), false);
  assert.equal(testAccountSignUpAllowed({ SIDERALE_TEST_SIGNUP: '1' }), false);
  assert.equal(testAccountSignUpAllowed({ SIDERALE_TELEGRAM_TEST_DC: '0', SIDERALE_TEST_SIGNUP: '1' }), false);
  assert.equal(testAccountSignUpAllowed({ SIDERALE_TELEGRAM_TEST_DC: '1', SIDERALE_TEST_SIGNUP: '0' }), false);
  assert.equal(testAccountSignUpAllowed({ SIDERALE_TELEGRAM_TEST_DC: '1', SIDERALE_TEST_SIGNUP: '1' }), true);
});

test('test DC override is only built when the test-DC flag is on', () => {
  assert.equal(testDataCenterFromEnv({}), null);
  assert.equal(testDataCenterFromEnv({ SIDERALE_TELEGRAM_TEST_DC: '0', SIDERALE_TEST_DC_ID: '2' }), null);
  assert.deepEqual(testDataCenterFromEnv({ SIDERALE_TELEGRAM_TEST_DC: '1' }), {
    id: 2,
    address: '149.154.167.40',
    port: 443,
  });
  assert.deepEqual(
    testDataCenterFromEnv({
      SIDERALE_TELEGRAM_TEST_DC: '1',
      SIDERALE_TEST_DC_ID: '1',
      SIDERALE_TEST_DC_ADDRESS: '149.154.175.10',
      SIDERALE_TEST_DC_PORT: '80',
    }),
    { id: 1, address: '149.154.175.10', port: 80 },
  );
  // Malformed explicit values are rejected instead of connecting somewhere guessy.
  assert.equal(
    testDataCenterFromEnv({ SIDERALE_TELEGRAM_TEST_DC: '1', SIDERALE_TEST_DC_ADDRESS: 'https://test.dc' }),
    null,
  );
  assert.equal(testDataCenterFromEnv({ SIDERALE_TELEGRAM_TEST_DC: '1', SIDERALE_TEST_DC_ID: '9' }), null);
  assert.equal(testDataCenterFromEnv({ SIDERALE_TELEGRAM_TEST_DC: '1', SIDERALE_TEST_DC_PORT: '0' }), null);
});

test('normalizeTestDataCenter validates the forced endpoint shape', () => {
  assert.equal(normalizeTestDataCenter(null), null);
  assert.equal(normalizeTestDataCenter({}), null);
  assert.deepEqual(normalizeTestDataCenter({ id: 2, address: '149.154.167.40', port: 443 }), {
    id: 2,
    address: '149.154.167.40',
    port: 443,
  });
  assert.equal(normalizeTestDataCenter({ id: 0, address: '1.2.3.4', port: 443 }), null);
  assert.equal(normalizeTestDataCenter({ id: 2, address: '  ', port: 443 }), null);
  assert.equal(normalizeTestDataCenter({ id: 2, address: '1.2.3.4', port: 70000 }), null);
});
