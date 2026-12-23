# Piano Chords (prototype)

A simple, piano-only chord viewer: search a song, see the chords above the lyrics, tap any chord to see it on a keyboard.
Content is scraped from the public web version of ultimate-guitar.com.

This is the **TypeScript prototype** (Vite + Capacitor). Once it is approved, it will be rewritten natively in Kotlin; the parser, chord logic and test fixtures are meant to serve as the spec.

## Features

- Search (chords only; versions of a song are grouped and ranked by votes)
- Chords above lyrics, wrapping cleanly on narrow screens
- Transpose −/+ with key-aware sharp/flat spelling, plus text size controls
- Piano keyboard for every chord (strip at the bottom; tap a chord for a large, labelled keyboard)
- Favorites stored on the device with the full sheet, so they open offline
- **Experimental** (song screen → `⋯`): AI chord detection from the song's YouTube audio, all on the phone.
  See [Experimental chord detection](#experimental-chord-detection).

## Project layout

```
src/
  scraper/ug.ts          search + tab page scraping (all selectors live here)
  net/http.ts            native HTTP on device (CapacitorHttp), Vite proxy in the browser
  music/chord.ts         chord parsing, notes, transposition, spelling
  sheet/parser.ts        [ch]/[tab]/[Section] markup -> lines
  sheet/render.ts        lines -> DOM (chord segments over lyrics, AI lane)
  piano/keyboard.ts      SVG keyboard + voicing
  store/                 Preferences/localStorage, favorites
  ui/                    views (search, song, favorites, experimental panel)
  experimental/          LRCLIB, YouTube bridge, essentia.js worker, alignment, comparison
android/                 Capacitor Android project
  app/src/main/java/com/pianochords/app/ytaudio/   native YouTube audio plugin (NewPipeExtractor)
test/                    Vitest suites + saved HTML/JSON fixtures
```

## Setup (Ubuntu)

Already done on this machine:

- Android SDK in `~/Android/Sdk` (platform-tools, Android 36, build-tools 36.1, emulator)
- JDK 21 in `~/.local/jdks/jdk-21.0.13.1+2`
- `ANDROID_HOME`, `JAVA_HOME` and `PATH` added to `~/.bashrc` (open a new terminal)

Still needs `sudo`, so run these yourself:

```bash
sudo snap install android-studio --classic          # Android Studio (uses the existing ~/Android/Sdk)
sudo apt install android-sdk-platform-tools-common  # udev rules so adb can see the Galaxy S25 over USB
```

In Android Studio's first-run wizard, choose **Custom** and point the SDK location at `~/Android/Sdk`.

### Galaxy S25: enable USB debugging

1. Settings → About phone → Software information → tap **Build number** 7 times.
2. Settings → Developer options → **USB debugging** on.
3. Connect a USB-C data cable, unlock the phone, accept the "Allow USB debugging" prompt.
4. `adb devices` should list the phone as `device` (if it says `unauthorized`, re-check the prompt on the phone).

Wireless alternative: Developer options → Wireless debugging → Pair with code, then
`adb pair <ip:port>` and `adb connect <ip:port>`.

## Commands

```bash
npm install
npm test            # unit tests (parser, chords, scraper, alignment, rendering)
npm run dev         # browser dev server; scraping goes through Vite's proxy (vite.config.ts)
npm run android     # build, sync and install/run on the connected phone
npm run apk         # just build android/app/build/outputs/apk/debug/app-debug.apk
```

Install a built APK manually: `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`.
Debug the WebView from desktop Chrome at `chrome://inspect`.

Node 22 is fine. Capacitor is pinned to 8.x because Capacitor 9 needs Node 24.

### Without the phone: emulator

An Android 16 (API 36) emulator called `s25_test` is set up:

```bash
$ANDROID_HOME/emulator/emulator -avd s25_test &   # add -no-window to run it headless
npm run android                                   # or: adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The whole flow was checked on it: search, song, favorite, offline reopen in airplane mode, and YouTube chord detection.
For "Let It Be", the app found the 3:51 recording, aligned 27/27 lyric lines, and measured 97% chord-set similarity
and 66% line agreement. Detection takes about 35 s end to end on the emulator (download + decode + analysis).
It should be faster on the S25.

## Experimental chord detection

Song screen → `⋯` → **Detect chords**. Everything runs on the phone:

1. **Synced lyrics** from [LRCLIB](https://lrclib.net) (line timestamps and the track length).
2. **YouTube**: the native `YtAudio` plugin (NewPipeExtractor) searches YouTube Music "songs", then videos, and picks
   the result whose length is within ±3 s of the synced lyrics (same recording). It downloads only the audio stream.
3. **Detection** in a Web Worker with essentia.js (HPCP chroma + `ChordsDetection`, 1 s window, major/minor triads),
   smoothed into timed segments. About 2 s for a 5-minute song on a laptop.
4. **Alignment**: sheet lyric lines are matched to the LRC lines (order-preserving DP on word overlap). Chords sounding
   during a line are spread across it and snapped to word starts. The position within a line is approximate.
5. **Comparison**: sheet chords reduced to major/minor. The best transposition (−5..+6) by chord-histogram
   similarity, plus per-line agreement. AI chords are shown in the sheet's key: green underline = agrees,
   red dotted = disagrees, `?` = suggestion on a line with no chords. "Transpose to match" applies the offset.

Results are cached per song. In the desktop browser this feature is disabled (no YouTube plugin).

Measured on local recordings: Piano Man had 95% chord-set similarity, correct key, 58% line agreement.
The Wonder of You had a key offset of −2 detected, 89% similarity, 68% line agreement.

### Licensing caveat

essentia.js is **AGPL-3.0**, NewPipeExtractor is **GPL-3.0**, and downloading YouTube audio is against
YouTube's Terms of Service. Fine for this internal prototype; replace or clear these before any public release.
