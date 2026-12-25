The user is a developer for the site "ultimate-guitar.com" who attempts to build a more user-friendly version of their existing app.

## Project notes
- TypeScript prototype (Vite + vanilla TS + Capacitor 8) for the Galaxy S25; to be ported to Kotlin after approval.
- Tests: `npm test` (Vitest, jsdom). Fixtures in `test/fixtures/` are real saved pages from the site.
- Scraping selectors live only in `src/scraper/ug.ts`. The mobile search page returns HTTP 404 for "no results", matches whole words only, and labels chord sheets "CRD" or "Chords" depending on the page variant.
- Dev browser uses Vite proxy prefixes `/_ugwww`, `/_ugtabs` (keep them non-overlapping).
- Android builds need `JAVA_HOME` = JDK 21 (`~/.local/jdks/jdk-21.0.13.1+2`); the system Java is 19.
- AI chord detection (essentia.js + YouTube audio) was removed on request (2026-12-23); chord display now uses smooth voicings chosen per position in the song, with a cost for leaving a chord's usual shape (`src/piano/voicing.ts`).
- Saved fixture pages contain the site's public keys (YouTube API key, payment client IDs): redact them before committing.
