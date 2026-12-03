'use strict';

// The build time shown in the About window. Kept free of Electron imports so it
// can be unit tested with `node --test`.
//
// `scripts/write-build-info.js` writes the Unix time of the build (UTC seconds,
// or SOURCE_DATE_EPOCH when set) to build-info.json right before electron-builder
// runs, and `build.files` packages it into app.asar. The time is stored as a
// number, never as formatted text: the About window converts it to the local
// time zone of the machine showing it, not of the machine that built it (the
// release is built on a GitHub runner in UTC).

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const BUILD_INFO_FILE = 'build-info.json';
// The last second a JavaScript Date can represent; anything past it is not a
// build time and would make `new Date()` invalid.
const MAX_EPOCH = 8_640_000_000_000;

const isUsableEpoch = (value) => Number.isSafeInteger(value) && value > 0 && value <= MAX_EPOCH;

// The Unix time to record for this build. SOURCE_DATE_EPOCH wins when it holds a
// usable value, as is customary for reproducible builds; anything else falls
// back to the clock.
function resolveBuildEpoch(env, nowMs) {
  const raw = typeof env.SOURCE_DATE_EPOCH === 'string' ? env.SOURCE_DATE_EPOCH.trim() : '';
  if (/^\d+$/.test(raw)) {
    const value = Number(raw);
    if (isUsableEpoch(value)) return value;
  }
  return Math.floor(nowMs / 1000);
}

// The recorded build time, or null when there is none: `pnpm start` runs from a
// checkout that has never been packaged, and a damaged file is not worth a crash.
function readBuiltAt(appRoot) {
  try {
    const { builtAt } = JSON.parse(fs.readFileSync(path.join(appRoot, BUILD_INFO_FILE), 'utf8'));
    return isUsableEpoch(builtAt) ? builtAt : null;
  } catch {
    return null;
  }
}

function versionLine(version) {
  return `Version ${version}`;
}

const pad = (value) => String(value).padStart(2, '0');

// `(YYYY-mm-dd HH:MM ZONE)` from a Date's local fields. Taking the Date rather
// than the epoch keeps the time zone out of the function, so the tests do not
// depend on the zone the machine running them is in.
function buildTimeLine(date, zone) {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return zone ? `(${day} ${time} ${zone})` : `(${day} ${time})`;
}

// What `date +%Z` may legitimately print: a letter abbreviation such as JST or
// PDT, or a numeric one such as +04 for zones that have no letters.
function isZoneAbbreviation(value) {
  return /^[A-Za-z]{2,6}$/.test(value) || /^[+-]\d{2}(\d{2})?$/.test(value);
}

// The local `YYYY-mm-dd HH:MM ZONE` of `epoch`, from date(1). The abbreviation
// is the one tzdata gives (the same answer as localtime_r's tm_zone); Intl is
// not used for it because its short names follow the display language: with an
// English locale it says GMT+9 where tzdata says JST. The date and time come
// from the same call so the two cannot disagree -- V8 and the C library do not
// always read a TZ value the same way (a POSIX rule string such as
// `EST5EDT,M3.2.0,M11.1.0`, for one). Resolves null where date(1) is not
// available or does not answer (Windows, for one), and the caller falls back to
// Date and Intl.
function localBuildTime(epoch, platform = process.platform, run = execFile, exists = fs.existsSync) {
  const format = '+%Y-%m-%d %H:%M %Z';
  let command;
  let args;
  if (platform === 'darwin') {
    command = '/bin/date';
    args = ['-r', String(epoch), format];
  } else if (platform === 'linux') {
    // An absolute path, not whatever `date` comes first on PATH.
    command = ['/bin/date', '/usr/bin/date'].find((candidate) => exists(candidate));
    args = ['-d', `@${epoch}`, format];
  }
  if (!command) return Promise.resolve(null);
  return new Promise((resolve) => {
    run(command, args, { timeout: 2000, windowsHide: true }, (error, stdout) => {
      const match = error ? null : /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) (\S+)$/.exec(String(stdout).trim());
      resolve(match && isZoneAbbreviation(match[2]) ? `${match[1]} ${match[2]}` : null);
    });
  });
}

// Intl's short name for the local zone at `date`: JST under a Japanese locale,
// GMT+9 under most others. Only used where tzdata has no answer.
function intlZoneName(date) {
  try {
    const part = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' })
      .formatToParts(date)
      .find((item) => item.type === 'timeZoneName');
    return part ? part.value : '';
  } catch {
    return '';
  }
}

module.exports = {
  BUILD_INFO_FILE,
  resolveBuildEpoch,
  readBuiltAt,
  versionLine,
  buildTimeLine,
  isZoneAbbreviation,
  localBuildTime,
  intlZoneName
};
