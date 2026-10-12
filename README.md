# Kynspal Striver Salon

React, Vite, TypeScript mobile-first salon booking PWA.

## Local development

```sh
npm install
npm run dev
```

Open the URL printed by Vite (usually http://localhost:5173). Vite HMR updates React components when saved. With Firebase variables unset, demo mode stores data in this browser's local storage; it does not sync between devices or provide real authentication.

Run checks with `npm test` and `npm run build`. No lint script or browser automation is configured.

## Assets and uploads

The app has no photo, logo, payment proof, screenshot, or other Firebase Storage upload. Replace artwork in `public/images/`: `salon-logo.svg`, `salon-background.svg`; add `owner-upi-qr.png` to provide the real UPI QR. No sample QR is included. Online payment remains pending until manually verified by the salon.

## Firebase setup (not deployed)

1. Create a Firebase project and register a Web App.
2. In Authentication sign-in methods, enable Email/Password and Anonymous.
3. Create Cloud Firestore. Do not enable Storage; this app does not use it.
4. Copy `.env.example` to `.env` and add the Web App values below. Do not place service-account credentials in frontend files.
5. Create the owner's email/password user in Authentication and note its UID.
6. Once Firestore rules have been reviewed and deployed through an explicitly approved process, add Firestore document `admins/{OWNER_UID}` with boolean `active: true`. There is no public registration route.
7. Sign in to the owner dashboard and save the initial business hours, services, and salon settings. No automatic demo-data migration occurs.
8. For Firebase CLI project setup, run `firebase login` then `firebase use --add`. Review `firebase.json`, `firestore.rules`, and `firestore.indexes.json` before deploying.

Required environment variables:

| Variable | Firebase Web App field |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` |
| `VITE_FIREBASE_APP_ID` | `appId` |

With no values the app uses demo mode. Partial configuration gives a startup error. Restart Vite after editing `.env`.

## Data and security

Firestore access is centralized in `src/lib/repository.ts`; initialization and owner auth are in `src/lib/firebase.ts` and `src/lib/auth.ts`. Customers use anonymous Auth sessions and can access only their own booking docs. The existing phone workflow filters that session's bookings; no OTP or booking-ID login was added. Owner email/password access requires an active `admins/{uid}` record. Firestore rules block unauthenticated access, owner-only writes, and customer payment verification. Booking conflicts are prevented with transactionally maintained minute locks. Review rules for your project before relying on them. Storage rules deny all access.

No Firebase deployment, live data migration, or production configuration was performed.

## Hosting preparation

After reviewing the project and explicitly approving deployment, run:

```sh
npm run build
firebase deploy --only firestore:rules,firestore:indexes
firebase deploy --only hosting
```

Firebase Hosting is configured for SPA routing in `firebase.json`. These deployment commands have not been run.
