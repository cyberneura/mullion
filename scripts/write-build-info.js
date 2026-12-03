#!/usr/bin/env node
'use strict';

// Records the build time for the About window. `pnpm pack` and `pnpm dist` run
// this right before electron-builder, which packages the file into app.asar
// (see `build.files`). The file is not committed: every packaged build writes a
// fresh one. See src/build-info.js.

const fs = require('node:fs');
const path = require('node:path');
const { BUILD_INFO_FILE, resolveBuildEpoch } = require('../src/build-info');

const target = path.join(__dirname, '..', BUILD_INFO_FILE);
const builtAt = resolveBuildEpoch(process.env, Date.now());
fs.writeFileSync(target, `${JSON.stringify({ builtAt })}\n`);
console.log(`${BUILD_INFO_FILE}: builtAt=${builtAt} (${new Date(builtAt * 1000).toISOString()})`);
