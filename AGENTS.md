# Mullion — notes for agents

Electron app. Read `README.md` first for what the thing does.

## Ground rules

- CommonJS, no build step. There is no bundler and no TypeScript; keep it that way.
- The renderer pages (`navigation.*`, `titlebar.*`, `qr.*`) run **sandboxed**
  with `contextIsolation: true`. Everything they can do goes through the named
  commands in `src/navigation-preload.js` (`src/qr-preload.js` for the QR
  window). Do not add a generic "send any channel" bridge.
- Never build renderer HTML with `innerHTML`. Page titles and URLs are
  attacker-controlled; `textContent` + `createElement` only.
- Remote pages live in their own session partition (`persist:mullion-content`)
  so nothing they store reaches the UI views. Anything fetched on a page's
  behalf — the favicon, for one — is fetched by the main process *in that
  partition* and passed to the UI as data. A UI view must never be pointed at a
  page-supplied URL, and a page-supplied URL must be scheme-checked before the
  main process fetches it: `session.fetch` follows `file:`.
- **`src/images.js` measures PNG and refuses everything else, on purpose.**
  Not an oversight and not a TODO: a JPEG can restate its size in a hierarchical
  frame header, leave it at zero and supply it after the first scan, or push a
  segment walk onto an offset of its choosing with bytes that are not markers.
  All legal. The format is refused because it cannot be measured cheaply and
  safely, and `test/images.test.js` keeps those shapes as cases so that anyone
  reinstating JPEG has to answer them first. Anything else parsed out of bytes a
  page chose belongs in a file like this one: no Electron import, a test per
  malformed case.
- **Content views run with no preload at all.** Both page gestures — the click
  that dismisses the navigation bar and the top-edge dwell that reveals it —
  come from `webContents` `input-event` in the main process, which a page can
  influence but not forge. Do not reintroduce a preload to read something the
  browser process already reports.
- **Neither route sees an out-of-process iframe.** Electron adds its input
  observer to the primary main frame's widget only, and Chromium routes a mouse
  event to the widget the hit test picked, so an embedded player swallows both
  gestures. A preload does not run there either. The only thing that would reach
  it is `nodeIntegrationInSubFrames`, which is experimental and widens the
  sub-frame's reach — it was tried and backed out. Do not write a comment
  claiming iframe coverage; check it against Electron's source first.
- Icons are Bootstrap Icons paths inlined as SVG in the markup. No webfont, no
  icon dependency, and no path data in the renderer scripts: a glyph the
  renderer has to build goes in a `<template>` and is cloned.
- **`resources/tray.png` is measured in points, not pixels**, so its height is
  the height the glyph gets in a 24pt menu bar. Sixteen is the number: at 32 it
  overflows and macOS crops it back to the bar, which is why enlarging the
  margin inside a 32px file changes nothing on screen — both versions render at
  the bar's full height and tower over every neighbouring icon. `tray@2x.png` is
  exactly double. Neither carries a margin of its own; the menu bar spaces its
  own items, and any margin in the file only makes the glyph smaller than the
  ones beside it. Check a change by measuring a screenshot of the bar against
  its neighbours (they sit at 15–18px), not by looking at the file.

## Releasing

A release is decided by the version in `package.json` on `main`: a push to
`main` releases that version if it is not published yet and is newer than the
latest release, and does nothing otherwise. Bumping the version inside a pull
request and merging it releases too. `pnpm release [patch|minor|major]` bumps
`package.json`, pushes the bump to `main`, watches the run that push started and
checks that the release really was published. `workflow_dispatch` is kept for
re-running a version whose run failed for a reason since fixed; it goes through
the same check, so it cannot publish anything twice.

`.github/workflows/release.yml` runs `plan` (is this version still to be
released?), `test` (`pnpm check` and `pnpm test`, also the only job on a pull
request), `build` (a signed and notarized universal dmg attached to a **draft**
release, then verified) and `publish`. Points that are not obvious:

- **What to release is a question about state, not about the diff.**
  `scripts/release-decide.sh` asks the releases API whether `v<version>` is
  published (a draft counts as not published) and whether it is newer than the
  latest release, so a revert of a bump, or pending runs taken in a different
  order than they were pushed, cannot roll the latest release (and the cask)
  back. `publish` asks again right before publishing, because "Re-run failed
  jobs" reuses the answer of a `plan` that already succeeded.
- **The tag is created by `publish`, at the built commit, before publishing.**
  `gh release edit --target` is ignored once a tag exists, and `--draft=false`
  publishes on the spot, so the tag is pinned first. `build` refuses to start
  over a leftover tag or draft for the same version rather than reusing it, so a
  run that failed after creating either needs that leftover deleted before a
  re-run.

- **Signing and notarization fail silently.** electron-builder without
  `CSC_LINK` does not error — it produces an unsigned app, and an unsigned app
  installed from a cask is quarantined and refused by Gatekeeper. The workflow
  checks the secrets before building and inspects the artefact after
  (`codesign`, `spctl`, `stapler validate`) rather than trusting a green build.
- **The dmg is notarized by the workflow, not by electron-builder.**
  electron-builder notarizes only the `.app`; `dmg.sign: true` in `package.json`
  makes it sign the dmg, and nothing more. An unnotarized dmg is rejected by
  `spctl -a -t open --context context:primary-signature` once downloaded, even
  though the app inside is notarized. The `Notarize and staple the dmg` step
  submits it with `notarytool`, staples it and checks it with `spctl` before the
  upload, so the uploaded file (and its hash) is the stapled one.
- **electron-builder never publishes the Release.** `--publish never` is
  intentional: its DMG and blockmap publishers run independently, and when no
  Release exists they can race into two drafts with the same tag. The workflow
  creates one draft with `gh`, uploads only the DMG, downloads it and compares
  its SHA-256. Do not restore `build.publish` or use `--publish always`.
- **The secrets live on this repository**, not on the organisation:
  `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_ID`,
  `APPLE_PASSWORD`, `APPLE_TEAM_ID`. The names match the other Cyberneura
  repositories so the values can be copied across, but electron-builder reads
  different ones, so the workflow maps them (`CSC_LINK`,
  `APPLE_APP_SPECIFIC_PASSWORD`). Unlike the Tauri repositories there is no
  manual `security create-keychain` step — electron-builder imports the
  certificate itself.
- **The Homebrew cask is a separate repository** (`cyberneura/homebrew-tap`,
  `Casks/mullion.rb`) and it updates itself: the tap checks the latest release of
  each project every hour and rewrites `version` and `sha256`. Nothing here
  pushes to it, so the cask can be up to an hour behind a new release.
- `build.artifactName` fixes the dmg's file name. The cask's `url` is built from
  it, so changing it breaks installs for every published version.

## Packaging

- **`build.files` lists the runtime assets one by one, and `resources/` is not
  a glob.** Only `tray.png` and `tray@2x.png` go in, because they are the only
  files the app reads at run time; `icon.png` remains the Windows/Linux build input. The dev-only macOS
  Dock image is `resources/app-icons/AppIcon.iconset/icon_512x512@2x.png`. An asset that a packaged build needs and that is not listed here
  does not fail loudly — `nativeImage.createFromPath()` returns an empty image
  and the tray icon is simply invisible. Check with
  `npx asar list dist/mac-*/Mullion.app/Contents/Resources/app.asar`.
- **`pnpm pack` is not `pnpm run pack`.** pnpm has a built-in `pack` that wins
  over the script of the same name, so `pnpm pack` writes an npm tarball and
  never runs electron-builder. Use `pnpm run pack`.
- `scripts/make-icns.sh` invokes the native size-specific generator. `mac.icon`
  points at `resources/icon.icns`; `mac.extraResources` installs Assets.car and
  `mac.extendInfo` names its catalog. Generation uses the fixed original in
  `resources/app-icons/`; development uses its padded 1024px PNG directly.
- A local build is unsigned unless the machine has the Developer ID certificate
  (`CSC_IDENTITY_AUTO_DISCOVERY=false` skips signing cleanly instead of failing),
  so it is good for checking what went into the bundle and little else.
  Gatekeeper behaviour can only be judged on the notarized artefact from CI.
- `pnpm local-deploy` (`scripts/local-deploy.sh`, also in `.j-menu.yaml`) is
  the exception: it pins `CSC_NAME` to the Cyberneura Developer ID (the
  keychain holds more than one) and notarizes through the `cyberneura-notary`
  keychain profile, then replaces `/Applications/Mullion.app`. It builds the
  host architecture only, not the universal dmg, and refuses to run while that
  Mullion is running: Electron starts helper processes from the bundle path, so
  a running copy would pick up the new bundle's helpers.

## About window

- **Not the standard About panel.** `role: 'about'` / `setAboutPanelOptions` has
  room for one version line only, and every Cyberneura desktop app shows
  `Version N.N.N` over `(YYYY-mm-dd HH:MM <zone>)`, the build time in the local
  time zone of the machine showing it. `showAbout()` in `main.js` formats both
  lines and passes them to `src/about.html` in the query string; the window has
  no preload and the page only sets `textContent`.
- **The build time is a Unix time in `build-info.json`**, written by
  `scripts/write-build-info.js` from `pnpm run pack` / `pnpm dist` right before
  electron-builder, and packaged through `build.files`. It is gitignored and
  never formatted at build time: the release is built in UTC. `SOURCE_DATE_EPOCH`
  overrides the clock. Without the file (`pnpm start`) the line reads
  `(development build)`. release.yml checks the file is in app.asar and fresh
  (`scripts/check-build-info.js`), since a missing `build.files` entry fails
  silently.
- **The second line comes from date(1)**, not `Intl`: `/bin/date -r <epoch> '+%Y-%m-%d %H:%M %Z'`
  on macOS, `/bin/date -d @<epoch> ...` on Linux (absolute paths, not PATH).
  `Intl`'s short names follow the display language (an English Mac in Asia/Tokyo
  gets `GMT+9`; tzdata says `JST`). Date, time and zone come from the one call:
  V8 and the C library can read the same `TZ` differently (a POSIX rule string
  shifted the hour by five in a test), so mixing `Date` hours with a date(1) zone
  can pair the wrong two. `Date` + `Intl` is only the fallback, which is what
  Windows gets. Measured on Linux with Node
  (Asia/Tokyo `JST` vs Intl `GMT+9`, Europe/London `BST` vs `GMT+1`, Australia/Sydney
  `AEDT` vs `GMT+11`); not yet confirmed inside the packaged app on a Mac.

## License notices (THIRD-PARTY-NOTICES.txt)

- `LICENSE` (MIT, Cyberneura) and `THIRD-PARTY-NOTICES.txt` are both in `build.files`
  and are bundled into app.asar. They are shown via **Third-Party Licenses** in the
  macOS app menu, the Help menu on other OSes, and the tray menu in menubar mode,
  each time right below About (a window without a preload that `loadFile`s the
  text as-is), and via `--license` (stdout).
- **When adding or upgrading a dependency, rerun `pnpm notices`
  (`scripts/generate-third-party-notices.sh`) and commit the result.** The same applies
  when upgrading Electron. `pnpm test` detects stale output with `--check` and fails.
  Dependabot PRs do not update the notices either, so regenerate them on the same
  branch before merging.
- Electron puts all production dependencies, transitively, into the asar, so the
  JavaScript section lists every entry from `pnpm licenses list --prod` (currently 0).
  devDependencies are not included.
- Bootstrap Icons are not a package; the SVGs are written inline, so the license text
  is placed in `third-party/bootstrap-icons/LICENSE` and the script reads it. When
  upgrading the version, update the version in the comment in `src/navigation.html`
  and this file together.
- **electron-builder deletes Electron's `LICENSES.chromium.html` on macOS**
  (`app-builder-lib/out/electron/electronMac.js`). The notices refer to this file, so
  `build.mac.extraResources` copies it back from `node_modules/electron/dist` into
  `Contents/Resources/`, and release.yml checks that it is present in the artifact.
  Electron 42 has no postinstall and `node_modules/electron/dist` does not exist until
  first use, so release.yml runs `node node_modules/electron/install.js` before building.
- When adding a new dependency under a GPL / LGPL / AGPL-family license, check with a
  human before adding it.

## Testing

`src/cli.js`, `src/targets.js`, `src/scripts.js`, `src/qrcode.js`,
`src/images.js`, `src/notices.js`, and `src/build-info.js` have no Electron imports so they can run under `node --test`. Keep new pure logic in
those files rather than in `main.js`, and add cases to `test/`.

```shell
pnpm test     # node --test
pnpm check    # node --check on every source file
```

The `test` job of the release workflow runs both on every pull request and
before every release build, so `pnpm test` and `pnpm check` are the gate — they
are also the last thing standing between a mistake and a signed artefact on the
internet.

The app itself cannot be launched headlessly in the agent environment, and
macOS packaging cannot be verified on Linux — say so instead of claiming a
run happened.

## Things that are easy to get wrong

- **Script injection scope.** `--js` / `--playwright` run for the command line
  targets and on Restart, not on every navigation. Widening that silently would
  leak the user's automation onto every site they browse to.
- **`buildInjection` needs the newline before `})()`** or a script ending in a
  `//` comment loses its terminator. There is a test for it.
- **The Playwright shim is spliced into an async function body**, not required
  as a module. Only declarations are legal at its top level.
- **Layout is owned by the main process.** `relayout()` sizes every view; the
  renderer only hides the rows it was told to hide. The title bar, the tab
  strip, the toolbar and the page are stacked bands that never overlap, so
  nothing floats over the page.
- **The macOS window buttons are positioned by us** (`trafficLightPosition`).
  Their vertical placement is derived from `TITLE_BAR_HEIGHT`, so changing the
  height keeps the buttons centred without further work. The horizontal
  `TRAFFIC_LIGHT_INSET` does not follow: it and `TRAFFIC_LIGHT_HEIGHT` are
  measured values, and the main process sends the inset to `titlebar.js` in the
  state push. Re-measure both if the buttons change size.
- **The bar is not optional on `about:blank`.** `navigationVisible` is the
  current state and `navigationPinned` the standing choice that outlives the
  session; neither is touched by the rule. `isNavigationBarVisible()` is what
  the layout and the state push read, and it answers whether the bar is on the
  screen: `isBarForcedUp()` puts it up on a blank tab, which has nothing to show
  and no way out of it, and either kind of full screen overrides that — window
  full screen inside `isBarForcedUp()`, a page in full screen at the top of
  `isNavigationBarVisible()`, both because asking for the screen is asking for
  the screen. Nothing is refused, though: a dismissal on a blank tab records itself,
  the bar simply does not move until the tab has a page. That matters because
  `Cmd+T` pins the bar on the way to focusing the address field, so a refusal
  would leave a new tab's pin with no way to undo it, all the way into
  `settings.json`. The one exception is the click in the page, which is the only
  dismissal the user did not ask for by name: it is aimed at the page, and the
  guard on it (`isBarForcedUp()` and `htmlFullScreen` at the `mouseDown`) covers
  both cases where the click cannot take the bar down — held up by a blank tab it
  is on the screen and staying there, under a page in full screen it is gone
  already.
- **`isBarForcedUp()` is the one place the rule lives**, and `isBlankUrl()` in
  `targets.js` (with tests) is the one place the blank test lives. Both the
  visibility the layout reads and the guard that asks "is this dismissal about a
  bar the user can see" go through them, so the two cannot drift apart.
- **The title bar toggles against what is on the screen**, not against
  `navigationVisible`, and it is `toggle-navigation` in the main process that
  decides — one copy of the rule, and no mirrored state in the renderer. The two
  values disagree in two places: on a blank tab, where a bar can be up that
  nothing asked for, and under a page in full screen, where a bar that was asked
  for is off the screen. Only the first is reachable by clicking, since the title
  bar has no row in full screen, and there a click on a bar the user is looking
  at has to put it away — otherwise it answers the opposite of what was asked and
  writes a pin into `settings.json` that was never wanted. `Cmd+L` is what pins
  from there.
- **A URL change can resize the chrome**, which is why `syncNavigationState()`
  calls `relayout()` when a tab crosses into or out of `about:blank`. The
  renderer can only hide a row; the band it sits in is sized by the main
  process, so a state push on its own leaves the page with a gap above it.
- **The unpackaged app is named by renaming Electron's own bundle directory**
  (`scripts/brand-dev-bundle.js`, run from `postinstall`), so in a dev checkout
  it is `node_modules/electron/dist/Mullion.app`. The menu bar reads
  `CFBundleName` / `CFBundleDisplayName` out of the plist, but the Dock tile
  ignores those and follows the directory name — measured both ways round.
  `node_modules/electron/path.txt` is rewritten with it, since that is how
  `require('electron')` finds the binary. `app.setName()` reaches none of this.
- **Do not rename the executable inside that bundle.** `app.isPackaged` is
  derived from its name, and `main.js` reads that flag to decide how much of
  `argv` belongs to Electron and whether to set the Dock icon itself. Renaming
  the binary makes a development run think it is packaged, and the app path
  arrives at the CLI parser as a target — every launch opens a dead `file://`
  tab. It does nothing for the Dock name either; the directory is what counts.
- **`src/qrcode.js` is checked two ways, and only one of them proves spec
  compliance.** The round-trip decoder in `test/` shows the encoder is
  self-consistent, which a mistake mirrored on both sides passes unnoticed.
  Conformance rests on `test/fixtures/qrcode-vectors.json`: whole matrices from
  an unrelated implementation, compared module for module. Touching the encoder
  means adding a fixture, not another round trip.

## macOS app icon

Run `bash scripts/generate-macos-icons.sh` with Xcode on macOS. Fixed artwork,
layout measurements, size-specific sources and the verification command are in
`resources/app-icons/README.md`. Small @1x backgrounds reach the canvas edges;
the glyph fits inside the central 80%. Larger backgrounds have 10% outer margins.
Do not replace the generated ICNS with `tauri icon` / `iconutil`: preserve the
ARGB small entries and the matching Assets.car / CFBundleIconName registration.
Native rendering is verified by `.github/workflows/macos-icons.yml`.
