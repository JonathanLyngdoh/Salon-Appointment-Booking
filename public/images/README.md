# Salon image assets

These files are served directly by Vite/Firebase Hosting. No image is uploaded to Firebase Storage.

The active paths are defined in `src/lib/brand.ts`:

- `salon-logo.svg` — header and installed-app logo.
- `salon-background-photo.png` — active site background (1672×941, about 1.7 MB).
- `payment-qr-20261014.jpg` — UPI QR shown during online payment.

Additional files:

- `salon-background.svg` — legacy/simple background, currently used only in the service worker shell list.
- `owner-upi-qr.jpg` — an exact duplicate of `payment-qr-20261014.jpg`; it is not referenced by the app.
- `admin-icon.svg` — admin manifest icon.

Replace assets directly and rebuild the static site. If you rename an active file, update `src/lib/brand.ts` (and `public/sw.js` for shell assets). The payment QR is publicly accessible; review it before publishing the repository or site.
