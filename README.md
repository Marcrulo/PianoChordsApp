# Piano Chords (prototype)

A simple, piano-only chord viewer: search a song, see the chords above the lyrics, tap any chord to see it on a keyboard.
Content is scraped from the public web version of ultimate-guitar.com.

This is the **TypeScript prototype** (Vite + Capacitor). Once it is approved, it will be rewritten natively in Kotlin; the parser, chord logic and test fixtures are meant to serve as the spec.

## Features

- Search (chords only; the three most-voted versions of a song are listed as separate entries)
- Search suggestions while typing; an unfinished title (“enter sand”) is completed automatically
- Recent songs on the start screen
- Chords above lyrics, wrapping cleanly on narrow screens; the uploader's text before the song is left out
- The screen stays on while a song is open; a slim bar at the bottom scrolls down almost a full page
- Transpose −/+ with key-aware sharp/flat spelling, plus text size controls
- **Smooth voicings**: every chord is shown in the inversion that makes the song's chord changes easiest
  for the left hand (shared notes stay under the same finger, the others move as little as possible).
  See [Smooth voicings](#smooth-voicings).
- Piano keyboard for every chord: tap a chord to see its keys and fingering, coloured by what changes from the
  previous chord; tap the left or right half of the popover to step to the previous or next chord
- Favorites stored on the device with the full sheet, so they open offline

## Project layout

```
src/
  scraper/ug.ts          search + tab page scraping (all selectors live here)
  net/http.ts            native HTTP on device (CapacitorHttp), Vite proxy in the browser
  music/chord.ts         chord parsing, notes, transposition, spelling
  sheet/parser.ts        [ch]/[tab]/[Section] markup -> lines
  sheet/render.ts        lines -> DOM (chord segments over lyrics)
  piano/voicing.ts       inversion candidates, finger-move cost, song-wide voicing optimisation
  piano/keyboard.ts      SVG keyboard (cropped to the keys in use)
  store/                 Preferences/localStorage, favorites, recent songs
  ui/                    views (search, song, favorites)
android/                 Capacitor Android project
test/                    Vitest suites + saved HTML fixtures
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
npm test            # unit tests (parser, chords, scraper, voicings, rendering)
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

The whole flow was checked on it: search, song, favorite, and offline reopen in airplane mode.

## Smooth voicings

`src/piano/voicing.ts` picks a **left-hand voicing for every chord position** in the song:

1. **Candidates**: every closed-position inversion of the chord with its lowest note between A2 and A3 (the left hand's register below middle C).
   Chords with more than four notes are thinned (the fifth goes first). A slash chord keeps its bass as the
   lowest note (`C/E` = E G C; `Am/G` = G under an A minor shape).
2. **Cost of a chord change**: fingers are matched in order (they cannot cross). A note under the same key
   costs nothing; each finger that moves costs 10 plus the semitones it travels; added or lifted notes cost 14.
3. **Usual shape per chord**: the cost of every chord change in the sheet, weighted by how often it happens, plus a
   small pull towards the middle of the range. The best combination is found exactly for normal songs
   (branch and bound) and by coordinate descent when a song has very many distinct chords.
4. **Choice per position**: the same chord may use another inversion where that makes the changes around it
   easier. Leaving the usual shape costs `SWITCH_COST` (10, about one finger move) each time, so chords keep one
   familiar shape unless switching clearly pays off. The cheapest path through the song is found exactly.

Result for C G Am F: C E G → B D G → C E A → C F A. For A ↔ E: C# E A ↔ B E G#, with the shared E held.
Voicings are recomputed after transposing. Tap a chord to see its left-hand fingering (5 = little finger) and
which keys are new, kept, re-fingered or released compared with the previous chord.
