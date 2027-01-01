# Fam Alert

Fam Alert is a free family safety app. It has its own repository and is separate from the AQS Cyber website.

Free family circle with live location, place alerts, SOS, check-ins, and Protect this drive crash checks.

This is a helper, not emergency dispatch. If someone is hurt, call local emergency services first.

## What it does

- Create a circle and share an invite code
- Share location only after each person turns it on
- Place arrive and leave alerts
- SOS and check-in
- Protect this drive: crash check, hard braking, rapid acceleration, speeding, phone movement
- 30-day location history
- Copy prompts into free Claude or free Grok

## Limits

- Browser crash detection is best-effort and works best with the page open
- This app cannot call 911 or send responders
- Only add people who agree to share

## Run locally

```bash
npm install
npm run dev
```

The local server uses an embedded database. A published copy uses Postgres.

## Tests

Drive and crash helpers live in `src/lib/drive-protect.ts`. After `npm run build`, the app should load, create a circle, and show the map.
