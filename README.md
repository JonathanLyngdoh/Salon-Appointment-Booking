# Kynspal Striver Salon

Mobile-first salon appointment booking PWA built with React, TypeScript, Firebase and Vite.

Customers can browse services, pick an available time, reserve a slot, and manage an upcoming appointment. The salon owner gets a private dashboard for bookings, payments, services, business hours, and calendar closures. When Firebase is not configured, the app runs in a local demo mode backed by browser storage.

> **Deployment status:** this repository is prepared for review and public release. It has not been deployed by this project, and no production Firebase project, live customer data, or payment gateway is included.

## Features

### Customer booking

- 90-day rolling appointment calendar using the salon's `Asia/Kolkata` timezone.
- Service selection with live pricing and duration.
- Availability generated from weekday business hours, operating periods, existing bookings, holidays, blocked dates, and blocked time ranges.
- Transactional per-minute slot locks to prevent two customers from claiming the same time.
- Online UPI payment flow with a salon-provided QR image and payment reference field. Payments are verified manually by the owner; there is no payment gateway integration.
- Pay-at-salon option.
- Booking confirmation with a booking ID.
- Phone-number lookup for the current signed-in customer session, with reschedule and cancellation controls.
- Installable PWA with a manifest, service worker, offline shell, and install prompt.

### Owner dashboard

- Email/password sign-in restricted to an active `admins/{uid}` Firestore document.
- Daily booking list with today/tomorrow shortcuts and search.
- Approve or reject online payments, complete appointments, and cancel confirmed bookings.
- CSV export of bookings.
- Service catalog management, including adding missing built-in starter services.
- Per-weekday business hours with multiple operating periods and configurable slot duration.
- Holiday, blocked-date, and blocked-time management.
- Salon settings for address, phone, payment UPI ID, and booking limits.
- Owner-only repair action for stale slot locks.

### Local demo mode

With no Firebase environment variables, the app stores settings, services, bookings, and closures in `localStorage`. Demo mode is intended for local UI exploration only: it does not sync between devices and has no real authentication or payment verification.

## Tech stack

- React 19 + TypeScript
- Vite 6
- React Router
- React Hook Form + Zod
- Firebase Authentication and Cloud Firestore
- `lucide-react` icons
- Hand-written service worker and web app manifests
- Node's built-in test runner for unit and Firestore rules tests

## Getting started

Requirements: Node.js 20+ and npm.

```sh
npm install
npm run dev
```

Open the URL printed by Vite, normally <http://localhost:5173>.

To use Firebase instead of demo mode, copy `.env.example` to `.env` and fill in every variable. Restart Vite after changing environment variables.

```sh
cp .env.example .env
```

### Environment variables

| Variable | Firebase Web App field |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` |
| `VITE_FIREBASE_APP_ID` | `appId` |

All five values are required for Firebase mode. A partial configuration produces a startup error. No value makes the app use local demo mode. Do not commit `.env` or service-account credentials.

## Firebase setup

1. Create a Firebase project and register a Web App.
2. Enable the Email/Password and Anonymous sign-in methods in Firebase Authentication.
3. Create Cloud Firestore. This app does not use Firebase Storage.
4. Add the Web App configuration to `.env` as shown above.
5. Create the owner's email/password user in Authentication.
6. After reviewing and deploying `firestore.rules`, create `admins/{OWNER_UID}` with `active: true`. There is no public owner-registration route.
7. Sign in at `/admin` and configure business hours, services, and salon settings.

The project also contains `.firebaserc` for the `kynspal-striver-salon` Firebase project and `firebase.json` for Hosting, Firestore, and the emulator. Review these before deploying to any project.

### Deploying

These commands have **not** been run as part of this repository's release preparation:

```sh
npm run build
firebase deploy --only firestore:rules,firestore:indexes
firebase deploy --only hosting
```

Firebase Hosting is configured for SPA routing. Firestore rules and indexes should be reviewed before deployment. `storage.rules` denies all access and is included only as a safety net if Storage is enabled in the project (`firebase deploy --only storage`). No production data migration is provided.

## Testing and quality checks

```sh
npm test          # unit tests for availability and slot-lock logic
npm run test:rules # Firestore emulator rules tests (requires Java)
npm run build     # TypeScript project build + Vite production bundle
```

Current verified results:

- `npm test`: **12/12 tests pass**.
- `npm run test:rules`: **12/12 tests pass** with a local JDK 21 and the Firestore emulator.
- `npm run build`: **passes**. Vite reports a bundle larger than 500 kB, so code splitting is a reasonable future improvement.
- `npm audit`: reports unresolved advisories in transitive dependencies, primarily through Firebase tooling. Review before production deployment; do not apply breaking major upgrades without testing.

`npm run test:rules` starts the Firestore emulator on port 8080 and uses the isolated `demo-gcb-rules` project ID.

## Security model and known limitations

- Customers sign in anonymously. Firestore rules allow them to read salon configuration and only their own booking documents.
- Owners sign in with email/password, and every owner operation is checked against an active `admins/{uid}` document.
- Booking creation is tied to transactionally created minute locks. The client writes every occupied minute in the same transaction as the booking.
- Firestore rules validate the service, duration, price, payment state, blocked dates, holidays, and the first minute lock for a new booking.
- Customer reschedules cannot change the service, duration, or price. They are rejected for holidays, blocked dates, or inactive services.

Known limitations that the owner should review before production use:

- **Minute-lock completeness:** Firestore rules cannot iterate the full `lockKeys` list. A modified client could create a booking while writing only its first lock. The shipped client writes all locks, but strong enforcement requires server-side validation such as a Cloud Function or a different lock schema.
- **Business-hours enforcement:** Firestore rules do not validate that a requested time falls inside business hours or outside blocked time ranges. The client does this, but a modified client is not prevented by the rules.
- **Past-date enforcement:** The client hides past times; the rules do not independently reject every past date/time.
- **Booking limits:** `maxBookingsPerPhone` is stored and editable in salon settings but is not enforced by the booking flow or Firestore rules.
- **Rate limiting and abuse controls:** There is no CAPTCHA, App Check, or per-user booking-rate limit configured. Anonymous sign-in can be abused to create documents.
- **Manual payments:** UPI payment references are self-reported. Only the owner's manual review confirms payment.
- **Public payment asset:** `public/images/payment-qr-20261014.jpg` is publicly served and contains a real UPI payment QR code. Replace or remove it if it should not be public.

No Firebase deployment, production configuration, data migration, or security-rule changes were performed against a live project during release preparation.

## Project structure

```text
src/
  main.tsx              Customer routes, booking flow, settings, and app shell
  AdminPanel.tsx        Owner dashboard
  lib/
    availability.mjs    Slot generation
    slot-locks.mjs      Minute-lock key helpers
    repository.ts       Firestore/local data access
    auth.ts             Anonymous customer and owner authentication
    firebase.ts         Environment-driven Firebase initialization
    data.ts             Defaults and starter services
    types.ts            Shared types
public/
  images/               Brand, background, and payment assets
  sw.js                 Service worker
  *manifest.webmanifest PWA manifests
tests/
  availability.test.mjs
  slot-locks.test.mjs
  rules/                Firestore emulator tests
firestore.rules         Firestore security rules
firestore.indexes.json  Firestore indexes
firebase.json           Hosting, Firestore, and emulator configuration
```

## Assets

Brand and payment images are plain files in `public/images/`; the app does not upload user photos or payment proof to Firebase Storage. The active paths are defined in `src/lib/brand.ts`.

The repository currently includes a 1.7 MB background photo and two identical copies of the UPI QR image (`owner-upi-qr.jpg` and `payment-qr-20261014.jpg`). Optimizing the background and removing the duplicate are recommended follow-ups, but they were left unchanged during the release audit.

## License

No license file has been added. Unless the repository owner adds one, the default copyright rules apply and the code is not offered under an open-source license. The owner should decide whether to add a license before promoting the project as open source.
