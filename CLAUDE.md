The user is a developer for the site "ultimate-guitar.com" who attempts to build a more user-friendly version of their existing app.

## Project notes
- TypeScript prototype (Vite + vanilla TS + Capacitor 8) for the Galaxy S25; to be ported to Kotlin after approval.
- Tests: `npm test` (Vitest, jsdom). Fixtures in `test/fixtures/` are real saved pages from the site.
- Scraping selectors live only in `src/scraper/ug.ts`. The mobile search page returns HTTP 404 for "no results".
- Dev browser uses Vite proxy prefixes `/_ugwww`, `/_ugtabs`, `/_lrclib` (keep them non-overlapping).
- Android builds need `JAVA_HOME` = JDK 21 (`~/.local/jdks/jdk-21.0.13.1+2`); the system Java is 19.
- Experimental chord detection (essentia.js AGPL, NewPipeExtractor GPL, YouTube ToS) is internal-only.
