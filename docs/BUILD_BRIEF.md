# Closeout build brief

Several people build this app at once, in ONE working tree. Read this first.

## What it is
White-label booking and till app for barbershops. Customer books, barber works his chair, owner closes the day.
The promise: by the end of the day every visit is settled and the drawer is counted.

## Sources of truth
1. `packages/domain/src/contract.ts`: the API. Paths, bodies, shapes, who may call. Build exactly this.
2. Design boards: `/home/claude/closeout/project/<Name>.dc.html` (names listed per area below). Layout, hierarchy and COPY come from there.
   See them: `cd /home/claude/closeout/tools && python3 sheet.py /tmp/<you>-boards.png 4 SalonHome Time Confirm` then Read the PNG.
3. `apps/mobile/src/ui/kit.tsx`, `src/theme/tokens.ts`: the components. Use them. No raw hex, no raw fontFamily, no new button styles.
4. Migration `apps/api/migrations/004_closeout.sql` and earlier ones: the database.
5. Old screens, for logic only: `git show 6e03200:apps/mobile/app/s/[slug]/time.tsx` (also index, book, visits, staff, admin/*, confirm, visit, barber, review, sign-in).

## Rules
- Touch only files you own. Shared and read-only: contract.ts, migrations, kit.tsx, tokens.ts, client.ts, hooks.ts, http.ts, context.ts, server.ts, nav.ts, seed.ts, package.json files, both _layout.tsx.
  Need a change there? SendMessage to "main" with the exact small change. Carry on with other work meanwhile. New dependencies: ask too.
- NEVER run git commands that write (add, commit, stash, checkout, reset, clean, restore). The lead commits. Read-only git is fine.
- Do not kill processes you did not start (no pkill/killall by pattern).
- Never put secrets in code. Never weaken RLS, permission checks, rate limits or money rules to pass a test.
- The machine has 2 cores and 7 GB. Typecheck through the lock: `flock /tmp/tsc.lock npx tsc --noEmit | grep <your paths>`. Other people's files will have errors. Only yours count.
- Server is the judge of permissions and prices. The app only hides.
- Every write: errors shown with ErrorNote, button busy while running, no double submit. Every read: loading, empty and error states (`Load`, `Empty`).
- Touch targets 44 pt or more, accessibilityLabel on icon-only buttons, works at 200% text, contrast from tokens only, reduced motion respected.
- Every screen must work at 360 px wide and on the web. RTL: use start/end, never left/right, in customer screens.
- Money: integer minor units. Format with the helpers in `@strop/domain` / `src/state/time.ts`. Times: salon timezone, never the phone's.
- testID on every control a test needs, in kebab-case with the area first: `book-continue`, `checkout-take`, `close-sign`.
- Words: plain, short, no jargon, no exclamation marks, no em dashes. Say what happens: "Hold 4:30", "Take $62", "Sign and close".
- Never show fake numbers. If data is missing, show an honest empty state.
- If a board shows something the contract has no data for (photos, card payment online, push), leave it out. List it in your report.

## Running it
- Local Postgres is up on /tmp:5432 (user postgres).
- API tests: `cd apps/api && TEST_DB_ADMIN="postgresql://postgres@localhost:5432/postgres?host=/tmp" TEST_DB_NAME=strop_<you> npx vitest run test/<yours>.test.ts`
- Your own full copy: `tools/dev/stack.sh <you> <port>`; web on port+1000. `... api` restarts the API and keeps data, `... web` rebuilds the app, `... stop` ends it. Web builds queue behind one lock, so batch your changes.
- Sign in on the web copy: demo phones in `apps/api/src/scripts/seed.ts` (DEMO). The dev code is returned by /v1/auth/otp/start as in the old sign-in screen.
- Look at your screens with Playwright (python, chromium installed) at 390x844, compare with the boards, fix what is off. Collect console errors: there must be none.
- API areas are built at the same time as the screens. If an endpoint is still 404, build against the contract types, and test it for real once it exists.

## Routes of the app (Expo Router, apps/mobile/app)
| Path | Screen | Owner |
|---|---|---|
| `/` | first screen: goes to last salon/home, or Welcome | ui-account |
| `/find` `/sign-in?next=` `/name` `/signed-out` `/choose` | find salon, phone+code, name, choose workplace | ui-account |
| `/open` (steps inside) | open a salon: kind, basics, hours, prices, import, ready | ui-account |
| `/account` `/account/{edit,notify,devices,delete}` | account, for all roles; `?slug=` keeps the salon to go back to | ui-account |
| `/platform` | all salons | ui-account |
| `/s/[slug]` | customer home, five layouts | ui-customer |
| `/s/[slug]/{book,time,visits,line,waitlist,group,cut,packs}` | customer | ui-customer |
| `/s/[slug]/{confirm,visit,rate,receipt,barber}/[id]` | customer | ui-customer |
| `/s/[slug]/chair` `chair/{line,due,earnings,growth,hours,home,close}` | barber | ui-chair |
| `/s/[slug]/chair/visit/[id]` `chair/cut/[id]` `/s/[slug]/checkout/[id]` | visit card, save the cut, checkout; also used by owner and desk | ui-chair |
| `/s/[slug]/shop` `shop/{line,walk-in,gaps,month,team,reviews,close,sell}` `shop/refund/[id]` `shop/day/[date]` | owner, admin and desk on a phone | ui-shop |
| `/s/[slug]/kiosk` `/s/[slug]/screen` | tablet at the door, wall screen | ui-shop |
| `/s/[slug]/admin` `admin/{close,income,grow,team,pay,services,stock,rules,reviews,access,look,customers,settings}` `admin/team/[id]` | web console | ui-console |
`homeFor(slug, role, wide)` in `src/nav.ts` says where a role lands. Not signed in: send to `/sign-in?next=<path>`.
Files: `src/<area>/...` for your components and `src/api/<area>.ts` for your hooks (area = account, customer, chair, shop, console).
Shared query keys: ["salon",slug], ["appointment",slug,id], ["calendar",slug,date], ["me"], ["line",slug]. After a write, invalidate what it changes.

## Report back (final message to the lead, under 350 words)
What works and how you checked it. What you left out and why. Bugs seen in other areas. Exact commands to re-run your tests.
