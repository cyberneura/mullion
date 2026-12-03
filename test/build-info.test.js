'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  BUILD_INFO_FILE,
  resolveBuildEpoch,
  readBuiltAt,
  versionLine,
  buildTimeLine,
  isZoneAbbreviation,
  localBuildTime,
  intlZoneName
} = require('../src/build-info');
const { checkBuildInfo } = require('../scripts/check-build-info');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mullion-build-info-'));
}

test('the version line is "Version" and the bare version', () => {
  assert.equal(versionLine('0.18.10'), 'Version 0.18.10');
});

test('the build line is the local date and time to the minute, zero-padded, in parentheses', () => {
  // Built from local fields: CI runs in UTC, so a Date from an epoch would make
  // the expected text depend on the machine.
  assert.equal(buildTimeLine(new Date(2026, 11, 3, 10, 20, 59), 'JST'), '(2026-12-03 10:20 JST)');
  assert.equal(buildTimeLine(new Date(2026, 0, 5, 7, 4), 'PDT'), '(2026-01-05 07:04 PDT)');
  assert.equal(buildTimeLine(new Date(2026, 0, 5, 0, 0), '+04'), '(2026-01-05 00:00 +04)');
  assert.equal(buildTimeLine(new Date(2026, 0, 5, 23, 9), ''), '(2026-01-05 23:09)');
});

test('SOURCE_DATE_EPOCH wins over the clock when it is a usable number', () => {
  const now = 1_800_000_000_500;
  assert.equal(resolveBuildEpoch({}, now), 1_800_000_000);
  assert.equal(resolveBuildEpoch({ SOURCE_DATE_EPOCH: ' 1764728400 ' }, now), 1_764_728_400);
  for (const bad of ['', 'abc', '-5', '0', '1.5', '8640000000001', '99999999999999999999']) {
    assert.equal(resolveBuildEpoch({ SOURCE_DATE_EPOCH: bad }, now), 1_800_000_000, bad);
  }
});

test('readBuiltAt reads build-info.json and gives null for anything unusable', () => {
  const dir = tempDir();
  assert.equal(readBuiltAt(dir), null);
  const file = path.join(dir, BUILD_INFO_FILE);
  fs.writeFileSync(file, '{"builtAt":1764728400}\n');
  assert.equal(readBuiltAt(dir), 1_764_728_400);
  for (const bad of ['not json', '{}', '{"builtAt":"1764728400"}', '{"builtAt":-1}', '{"builtAt":1.5}', 'null']) {
    fs.writeFileSync(file, bad);
    assert.equal(readBuiltAt(dir), null, bad);
  }
});

test('zone abbreviations are letters or a numeric offset, nothing else', () => {
  for (const good of ['JST', 'PDT', 'UTC', 'AEDT', '+04', '-0330']) assert.ok(isZoneAbbreviation(good), good);
  for (const bad of ['', 'GMT+9', 'J S T', 'Japan Standard Time', '+4', '$(id)', 'JST\nX']) assert.ok(!isZoneAbbreviation(bad), bad);
});

test('localBuildTime asks date(1) for the local date, time and zone with the platform-specific flags', async () => {
  const calls = [];
  const fake = (answer) => (command, args, options, callback) => {
    calls.push([command, args]);
    callback(null, answer);
  };
  const exists = (candidate) => candidate === '/usr/bin/date';
  assert.equal(await localBuildTime(1764728400, 'darwin', fake('2025-12-03 11:20 JST\n')), '2025-12-03 11:20 JST');
  assert.equal(await localBuildTime(1764728400, 'linux', fake('2025-12-02 18:20 PST\n'), exists), '2025-12-02 18:20 PST');
  assert.deepEqual(calls, [
    ['/bin/date', ['-r', '1764728400', '+%Y-%m-%d %H:%M %Z']],
    ['/usr/bin/date', ['-d', '@1764728400', '+%Y-%m-%d %H:%M %Z']]
  ]);
  assert.equal(await localBuildTime(1764728400, 'linux', fake('2025-12-02 18:20 PST'), () => false), null);
  for (const bad of ['garbage output', '2025-12-03 11:20 GMT+9', '2025-12-03 11:20', '2025-12-03 11:20 JST extra']) {
    assert.equal(await localBuildTime(1764728400, 'darwin', fake(bad)), null, bad);
  }
  assert.equal(await localBuildTime(1764728400, 'darwin', (c, a, o, cb) => cb(new Error('ENOENT'), '')), null);
  assert.equal(await localBuildTime(1764728400, 'win32', fake('2025-12-03 11:20 JST')), null);
});

test('localBuildTime reads the real date(1) on this machine', { skip: !['darwin', 'linux'].includes(process.platform) }, async () => {
  // Machine-dependent, so only the shape is checked.
  const local = await localBuildTime(1764728400);
  assert.match(String(local), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+$/);
});

test('the Intl fallback gives a short, single-line name', () => {
  // Locale-dependent: some locales put a space in it (sw-KE says "GMT +5:30"),
  // so only the length and the absence of line breaks are checked.
  const name = intlZoneName(new Date(1764728400 * 1000));
  assert.ok(name.length > 0 && name.length <= 16 && !/[\r\n]/.test(name), name);
});

test('packaging writes build-info.json and bundles it', () => {
  for (const script of ['pack', 'dist']) {
    assert.match(pkg.scripts[script], /node scripts\/write-build-info\.js && electron-builder/, script);
  }
  assert.ok(pkg.build.files.includes(BUILD_INFO_FILE));
});

// A minimal asar: an 8-byte size pickle, a header pickle holding the JSON
// index, then the file bodies.
function writeAsar(target, files) {
  const index = { files: {} };
  const bodies = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const body = Buffer.from(text);
    index.files[name] = { size: body.length, offset: String(offset) };
    bodies.push(body);
    offset += body.length;
  }
  const json = Buffer.from(JSON.stringify(index));
  const padded = Math.ceil(json.length / 4) * 4;
  const headerPickle = Buffer.alloc(8 + padded);
  headerPickle.writeUInt32LE(4 + padded, 0);
  headerPickle.writeUInt32LE(json.length, 4);
  json.copy(headerPickle, 8);
  const sizePickle = Buffer.alloc(8);
  sizePickle.writeUInt32LE(4, 0);
  sizePickle.writeUInt32LE(headerPickle.length, 4);
  fs.writeFileSync(target, Buffer.concat([sizePickle, headerPickle, ...bodies]));
}

test('check-build-info finds a fresh build-info.json in app.asar and rejects the rest', () => {
  const dir = tempDir();
  const asar = path.join(dir, 'app.asar');
  const now = 1_764_728_400;

  writeAsar(asar, { 'package.json': '{}', [BUILD_INFO_FILE]: `{"builtAt":${now - 60}}\n` });
  assert.equal(checkBuildInfo(asar, 86400, now), null);

  writeAsar(asar, { 'package.json': '{}' });
  assert.match(checkBuildInfo(asar, 86400, now), /missing/);

  writeAsar(asar, { [BUILD_INFO_FILE]: `{"builtAt":${now - 90000}}` });
  assert.match(checkBuildInfo(asar, 86400, now), /not this build/);

  writeAsar(asar, { [BUILD_INFO_FILE]: '{"builtAt":"soon"}' });
  assert.match(checkBuildInfo(asar, 86400, now), /no usable builtAt/);
});
