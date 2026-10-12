# Salon image assets

Replace these files directly to update the local, no-upload brand assets:

- `salon-logo.svg` — header and installed-app logo.
- `salon-background.svg` — site background. Keep the same filename or update `src/lib/brand.ts`.
- `owner-upi-qr.png` — the owner’s real UPI QR image. This file is intentionally not included; add the genuine QR image before enabling online UPI instructions.

No image is uploaded to Firebase. Rebuild and deploy the static site after replacing an asset.
