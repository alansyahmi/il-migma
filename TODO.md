# Adjective Page Task

## Steps:
- [x] Verify Entry.tsx has AdjectiveEntryView (complete)
- [x] Confirm types/schema/backend support (complete) 
- [x] Test with adj-rmiedi entry (dev server running: http://localhost:5174/entry/adj-rmiedi)
- [x] Updated MorphologyGrid.tsx to use horizontal layout for adjectives/participles on desktop
- [ ] Verify the horizontal layout is working correctly in the browser

Status: 
1. First task complete: Adjective view now shows for adjective entries.
2. Second task in progress: Modified MorphologyGrid.tsx to use horizontal layout for adjectives/participles on desktop, but may need further adjustments.

Note: The browser test showed the adjective entry is displaying, but the morphology section still appears to be in vertical layout. Need to check if there are any CSS issues or if the media query is working correctly.


- [ ] entry gender refactoring, finish remaining POS entry.tsx views, polishing entry.tsx UI
- [ ] refactor AdvancedSearch filters

## Post-1000 Maltese Lexicography Queue

Start these after completing the 1000-word entry review:

- [ ] Research Maltese historical units and document their values, usage, and sources.
- [ ] Study the roots listed in `references-academic/roots.xls`, grouping and ordering them by initial letter count, beginning with the letter that has the fewest roots.

---

## Bug Discovery Audit — 2026-11-30

Audit scope was the checkout at commit `0947622`, including the pre-existing local edits visible during the audit. The findings below preserve the earlier TODO items above.

### Confirmed Bugs

#### BUG-001 — Public morphology migration endpoint runs schema and data migrations

- **Severity** High
- **Affected subsystem** API authorization and database migrations
- **Affected files** `functions/api/admin/migrate-morphology.js:8-16`; migration helpers in `src/lib/adjMorphology.ts:231-320`, `src/lib/participleMorphology.ts:71-138`, `src/lib/numeralMorphology.ts:1908-1987`, and `src/lib/verbMorphology.ts:972-1037`
- **Expected behavior** Requests that trigger admin database migrations require a verified admin identity.
- **Actual behavior** The POST handler creates a database client and calls five schema/backfill helpers without checking a token. The helpers add tables or columns and backfill rows from legacy entry fields. No functions middleware was found that would guard this route.
- **Reproduction conditions** Send a POST to `/api/admin/migrate-morphology` without an `Authorization` header while the endpoint has valid database configuration. In a safe local probe with no database configuration, the unauthenticated handler returned `500` with `TURSO_URL is not configured` instead of rejecting the request as unauthorized. No database was contacted or modified during the probe.
- **Root cause** This route omits the admin verification used by neighboring migration and CRUD endpoints, and there is no global functions middleware enforcing it.
- **Supporting evidence** `functions/api/admin/migrate-morphology.js:8-16` proceeds directly from `getDbClient(env)` to all five `ensure*Table(..., { backfill: true })` calls. The backfill helpers contain `ALTER TABLE`, `CREATE TABLE`, and `INSERT OR REPLACE` operations.
- **Verification status** CONFIRMED by control-flow inspection and a no-database unauthenticated handler probe.

### Unverified Findings

#### FND-001 — Admin authorization accepts arbitrary tokens when the Clerk secret is absent

- **Severity** High if the production secret is absent or set to `dummy`
- **Affected subsystem** Admin API authentication
- **Affected files** `functions/api/admin/entries.js:26-35`, with equivalent guards in several other admin route files
- **Expected behavior** Production admin routes reject requests unless Clerk verifies the caller's token and admin role.
- **Actual behavior** After checking that a non-empty token exists, `verifyAdmin` returns `true` when `CLERK_SECRET_KEY` is missing or equals `dummy`. A direct safe invocation with a non-local URL, an arbitrary bearer token, and an empty environment returned `true`.
- **Root cause** The missing-secret and dummy-secret branches share the local development bypass and return success without verifying the token.
- **Why unverified** The source behavior is reproduced, but the deployed Cloudflare Pages secret configuration was not available for inspection, so exposure in production is unknown.
- **Verification status** UNVERIFIED for deployment impact.

### Technical Observations

No additional technical observations were confirmed as separate findings during this pass.

### Testing Results

- Existing Node tests passed, 112 tests across 23 test files, using `node --experimental-strip-types --test scripts/*.test.mjs scripts/entry-quality/entryQuality.test.mjs`.
- TypeScript project compilation passed with `node node_modules/typescript/bin/tsc -b`.
- The production Vite build passed with the installed Node 26 runtime. The default Node 24 runtime could not load the installed Rollup native binary because macOS rejected its code signature.
- ESLint failed with 10 errors and additional warnings. The errors are four unused imports in `scripts/verify-debug-entries.ts:12-15`, one `prefer-const` error in `src/components/admin/EntryManager.tsx:682`, and five unused catch bindings or empty catch blocks in `src/lib/api.ts:798, 913, 924, 984, 1023`.
- No live or production database requests were made. Browser, mobile, and accessibility behavior was not exercised.

### Investigation Coverage

- Reviewed the application architecture and route declarations, Cloudflare Pages API routes and admin authorization patterns, database schema and migrations, shared API/search code, Maltese case-folding helpers, morphology table helpers, import parsing, and existing automated tests.
- The checkout contains 648 files outside dependencies and Wrangler state. This pass used targeted source review and automated checks rather than a line-by-line review of every file or a semantic audit of the full lexical corpus.
- Production database behavior, deployed environment secrets, interactive browser behavior, mobile layouts, and accessibility remain unverified.
- No application source, data, tests, or configuration files were modified. Only this TODO.md file was updated during the audit. Pre-existing local edits remain untouched.
