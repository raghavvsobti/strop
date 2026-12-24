# Closeout

White label booking and till app for barbershops: the customer books, the barber works his chair, the owner closes the day. One codebase for the customer app, barber app and admin console on iOS, Android and web, backed by one PostgreSQL database.

## What is in this repo

| Path | What it is |
| --- | --- |
| `packages/domain` | Booking rules in pure TypeScript: open times, prices, policies, money split, status changes. Shared by the API and the apps. |
| `apps/api` | Fastify REST API, PostgreSQL migrations, seed data. |
| `apps/mobile` | Expo SDK 58 app (React Native 0.88, Expo Router, Reanimated 4, SVG). Customer, barber, shop, door tablet, wall screen and web console. |
| `apps/site` | Landing page. Plain HTML, CSS and JavaScript. |
| `design/closeout` | Logo files and the scripts which drew the design boards. |
| `tools/dev` | `stack.sh` gives you a private database, API and web copy. |
| `tools/e2e` | Browser end-to-end run against a real API and database. |

## Run it locally

Needs Node 22.11 or newer, pnpm 10 and PostgreSQL 16.

```sh
pnpm install
pnpm --filter @strop/domain build

# Database: create it, then apply migrations and demo data
createdb strop
export DATABASE_OWNER_URL=postgres://postgres@localhost:5432/strop
pnpm db:migrate
pnpm db:seed

# API on port 4000 (connects as strop_app, a role without row level security bypass)
cp apps/api/.env.example apps/api/.env   # then edit JWT_SECRET
pnpm dev:api

# App: press w for web, i for iOS, a for Android
EXPO_PUBLIC_API_URL=http://localhost:4000 pnpm dev:app
```

Phones need a development build: `npx expo run:ios` or `npx expo run:android` in `apps/mobile`, or an EAS development build.

### Demo accounts

Sign in with any of these phone numbers. In development the API returns the one-time code and the app shows it on screen.

| Phone | Who |
| --- | --- |
| +15550100001 | Maya, owner of Halden Barber Co. On a phone she gets the shop screens, on a wide screen the web console. |
| +15550100011 | Idris, barber at Halden and master barber of his own account, Idris Cuts. |
| +15550100014 | Rafael, barber at Halden, takes home visits. |
| +15550100021 | Sam, a customer. |
| +15550100000 | The person who runs the platform. Sees every salon at `/platform`, never their money. |

Salon codes: `halden` (salon) and `idris-cuts` (master barber).

## Deploy

See [DEPLOY.md](DEPLOY.md). Pushes to `main` are tested, then the database is migrated and the API deployed to Render. The two websites deploy on Vercel.

## Tests

```sh
pnpm --filter @strop/domain test    # 33 tests: slot engine incl. daylight saving, pricing, policy, money split
pnpm --filter @strop/api test       # 170 tests against a real PostgreSQL, run as a non-superuser owner like a managed host
tools/e2e/run.sh                    # the whole app in a browser, each area on a fresh copy of the demo salon
```

The API tests create and drop a `strop_test` database. Set `TEST_DB_ADMIN` to a superuser connection if PostgreSQL is not on the local socket.

## Design decisions in code

- **No double booking.** A PostgreSQL exclusion constraint on the barber as a person blocks overlapping bookings across every account he works in, including a master barber's own account.
- **Tenant isolation.** Row level security on every tenant table, forced for the owner too. The API connects as a role that cannot bypass it.
- **Holds.** Picking a time holds it for 5 minutes. Stale holds are released before each new booking and by a job every minute.
- **Policies are settings.** Home visit share, who collects, when customers pay and safety rules resolve as barber override, then salon, then platform default. Each booking stores the policy it was made under.
- **Address privacy.** A home visit address reaches the barber only after he accepts. This is fixed, not a setting.
- **Money.** Integer minor units everywhere.

## Not built yet

| Item | Status |
| --- | --- |
| Online payments, deposits, prepayment | Options exist in policies and are switched off until a payment provider is chosen. |
| Push and email sending, reminder texts | Queued in the `notification` table. Sign-in codes are texted through Twilio. |
| Windows and Mac desktop apps | Planned as the web build in a Tauri shell. Not started. |
| Opening hours, shift changes and per-barber prices | Set through the salon file for now. Team, services and brand have screens. |
| Add to calendar, logo upload | Not started. |
| Dedicated store apps per salon | `EXPO_PUBLIC_TENANT` opens the app straight into one salon. EAS build profiles per tenant are next. |
| Background jobs | One timer in the API process. Moves to BullMQ with reminders and report rollups. |
| OpenAPI contract and generated client | The app uses a hand-written typed client for now. |
| Address search | Home visits use the device location plus a typed address. A geocoding provider is next. |

## Verified so far

- Domain and API test suites pass. The API suite ran 15 times in a row with no failure.
- Web, iOS and Android JavaScript bundles build, including Hermes bytecode for both phone platforms.
- The browser run completes every journey with zero console errors.
- Not yet run on a phone, simulator or emulator.
