# Instructions for coding agents: safetycatch-photo-privacy (SafetyCatch Photo)

This file is for AI coding agents and the people who direct them. [CONTRIBUTING.md](CONTRIBUTING.md) has the full guide; this page lists the rules that most often go wrong.

## Commands

```bash
pnpm install --frozen-lockfile        # no engine needed; this app is self-contained
pnpm run check                        # typecheck, all tests, docs check, build: must pass
node --test --test-concurrency=2 "test/**/*.test.ts"   # tests only; never a bare `node --test`
pnpm run knip                         # unused files, exports, dependencies (CI runs it)
pnpm run smoke                        # real-browser test (Chrome or Edge); run it when you touch src/app/ or scripts/
SMOKE_URL=https://safetycatch.github.io/safetycatch-photo-privacy/ pnpm run smoke   # after a deploy
node ../safetycatch/design/sync-tokens.ts --check   # when the suite repo sits next to this one
```

Run only one browser smoke test at a time on a machine.

## Rules for every change

- Read the files you change and their callers first. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) is the map; [THREAT_MODEL.md](THREAT_MODEL.md) says what must stay true.
- Photos never leave the device: no network use, no telemetry, no CDN. The build scans the output for remote host names and fails on one.
- Cleaning is an allow-list: keep only what the picture needs. A file that cannot be read or cleaned completely says so; it is never called "clean" or "safe". Never weaken `verify`.
- Faces found automatically are always covered solid (`coverBoxes` in `src/lib/redact.ts`); never add a light blur.
- Never weaken or delete a test to make a change pass. A test that encodes old behaviour may change only with a CHANGELOG line that says why. Test files are built in memory by `test/helpers/`; never commit a real photo with real location data.
- **Strings:** every new string goes into `src/lib/messages.ts` and all seven catalogs in `src/lib/i18n/` (es, fr, pt, id, hi, ur, ar); `test/i18n-0.6.test.ts` checks that they are complete. Say in the CHANGELOG when translations are machine translations.
- **Colours:** `src/app/safetycatch-tokens.css` is a copy of the suite's `design/safetycatch-tokens.css`; change it only with `sync-tokens.ts --write` from the suite.
- **Storage** names start with `safetycatch-photo` (the published copy shares its web address with other apps); read storage as untrusted input.
- Every user-visible change gets a CHANGELOG entry, updated README/docs where they describe the behaviour, and tests. When it adds or changes a requirement, update the matching `PHO-` requirement in the suite's SRS (https://github.com/safetycatch/safetycatch/tree/main/docs) or say in the pull request that it needs one.
- Do not tag, deploy or release unless the maintainer asked for it.
