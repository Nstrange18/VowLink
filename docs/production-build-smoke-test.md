# Production build: blank page and smoke test

## What happened
Commit `39fffda` (11 December 2026, Sonner replacing react-toastify) made every page of the compiled site blank with `ReferenceError: Cannot access 'o' before initialization`. It was found and fixed on 17 December in `1ff4f32`. The branch was never deployed.

## Root cause
1. `client/vite.config.js` splits packages into named chunks. `react-vendor` listed React and React Router, but not the packages they depend on (`scheduler`, `cookie`, `set-cookie-parser`), so those fell into the general `vendor` chunk.
2. `vendor` also held packages that import React. The two chunks therefore imported each other. Rollup warned "Circular chunk: vendor -> react-vendor -> vendor", but the build still succeeded.
3. The cycle was already there in the previous commit (`3e09798`), which still rendered when rebuilt. `react-toastify` had its own place in `app-vendor`. `sonner` was not listed, so it landed in `vendor`, and it uses React as soon as it loads. With the cycle, `vendor` runs before `react-vendor` has finished, so React does not exist yet.

The dev server and unit tests do not use these chunks, and CI only checked that the build succeeded.

## Fix
- React's and React Router's own dependencies now live in `react-vendor`, so the cycle is gone.
- A circular chunk now stops the build (`onwarn` in `vite.config.js`). Putting the old chunk list back makes `npm run build` fail.

## Smoke test
Run from `client`:

| Command | Covers | Needs |
| --- | --- | --- |
| `npm run smoke` | Public pages, direct visits, refresh, WhatsApp link forwarding, link privacy | Chrome or Edge |
| `npm run smoke:full` | The above, plus sign-in, event dashboard, invitations, a saved RSVP, marketplace, Super Admin | Also `mongod` |

Both compile the app into a temporary folder and serve it like Vercel (real files, then `index.html`), not with the Vite dev server. They fail on an uncaught exception, a missing file or a blank page. The full run starts its own synthetic API and database on separate ports. Chrome can reach only 127.0.0.1.

CI is set to run `npm run smoke` after the build.

Limits: Chrome only; it does not test Vercel's own hosting, analytics files or real API settings.
