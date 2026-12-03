#!/usr/bin/env node
'use strict';

// Checks that a packaged app.asar carries build-info.json with a fresh build
// time. A file missing from `build.files` does not fail electron-builder; the
// About window would just say "(development build)" in a signed release, so
// release.yml runs this on the artefact.
//
//   node scripts/check-build-info.js <path/to/app.asar> [max-age-seconds]
//
// Reads the asar header directly (a Chromium pickle holding a JSON index, then
// the file bodies) so that it needs no dependency.

const fs = require('node:fs');
const { BUILD_INFO_FILE } = require('../src/build-info');

function readAsarFile(asarPath, name) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const sizeBuffer = Buffer.alloc(8);
    fs.readSync(fd, sizeBuffer, 0, 8, 0);
    const headerPickleSize = sizeBuffer.readUInt32LE(4);
    const headerBuffer = Buffer.alloc(headerPickleSize);
    fs.readSync(fd, headerBuffer, 0, headerPickleSize, 8);
    const jsonLength = headerBuffer.readUInt32LE(4);
    const header = JSON.parse(headerBuffer.toString('utf8', 8, 8 + jsonLength));
    const entry = header.files && header.files[name];
    if (!entry || entry.unpacked || typeof entry.offset !== 'string' || !Number.isSafeInteger(entry.size)) return null;
    const body = Buffer.alloc(entry.size);
    fs.readSync(fd, body, 0, entry.size, 8 + headerPickleSize + Number(entry.offset));
    return body.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function checkBuildInfo(asarPath, maxAgeSeconds, nowSeconds) {
  const text = readAsarFile(asarPath, BUILD_INFO_FILE);
  if (text === null) return `${BUILD_INFO_FILE} is missing from ${asarPath}`;
  let builtAt;
  try {
    ({ builtAt } = JSON.parse(text));
  } catch (error) {
    return `${BUILD_INFO_FILE} is not JSON: ${error.message}`;
  }
  if (!Number.isSafeInteger(builtAt) || builtAt <= 0) return `${BUILD_INFO_FILE} has no usable builtAt: ${text.trim()}`;
  const age = nowSeconds - builtAt;
  if (age < -300 || age > maxAgeSeconds) return `${BUILD_INFO_FILE} says builtAt=${builtAt}, which is not this build`;
  return null;
}

if (require.main === module) {
  const [asarPath, maxAge = '86400'] = process.argv.slice(2);
  if (!asarPath) {
    console.error('Usage: node scripts/check-build-info.js <app.asar> [max-age-seconds]');
    process.exit(2);
  }
  const problem = checkBuildInfo(asarPath, Number(maxAge), Math.floor(Date.now() / 1000));
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  console.log(`${BUILD_INFO_FILE} is present and fresh in ${asarPath}`);
}

module.exports = { readAsarFile, checkBuildInfo };
