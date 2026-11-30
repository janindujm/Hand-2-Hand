# Hand-2-Hand

A mobile-first web platform where students share learning resources. A student requests an item and gets a code. A helper lists an item and drops it at the pickup point. The two are matched **by code only**, and neither side ever learns who the other is.

Supports SDG 10 (core), SDG 4, 12, 16 and 17.

## Architecture

```
Browser ──HTTPS──► CloudFront ──┬── /*      ──► S3 (private)  React app
                                └── /api/*  ──► API Gateway (HTTP API) ──► Lambda ──► DynamoDB
```

- **Frontend:** React + Vite, mobile-first, Sinhala / Tamil / English.
- **API:** one Node.js Lambda ([backend/src/index.js](backend/src/index.js)). All privacy rules are enforced here, and every response is shaped for the caller's role.
- **Database:** one DynamoDB table ([backend/src/db.js](backend/src/db.js) documents the key design) with three indexes:
  - `byOwner`: a user's own items
  - `queue`: the matching queue (a sparse index)
  - `byType`: counts and the semester wipe

  Matching uses DynamoDB transactions with conditions, so one item can never go to two students.
- **Sign-in:** any valid email by default. The email is turned into an HMAC on the server and never stored. The session is a signed token (30 days for students, 12 hours for coordinators). The coordinator code is checked on the server.

## Features

| Area | What it does |
|---|---|
| Two entry points | **I need something** / **I can help** |
| Catalogue | Stationery, drawing tools, calculators, laptops & devices, project tools, notes & past papers |
| Request flow | Pick an item, get a `REQ-XXXX` code, collect at the pickup point when ready |
| Helper flow | List an item (anonymous by default, or with a label like "A senior from Batch 21"), get an `OFF-XXXX` drop-off code |
| Matching | Automatic, first come first served, items already at the pickup point first, no self-matching |
| Coordinator | Inventory counts, pickup desk (OFF / REQ / RET codes), walk-in donations, pickup log, with no identities |
| Privacy | Role-by-data matrix on the Privacy page, pickup-point handover, end-of-semester wipe that keeps only anonymous totals |
| Extras | Anonymous thank-you notes, three languages, return-for-reuse (`RET-XXXX`), notes & past-papers library |
| Impact | Requests fulfilled, active helpers, items returned, yearly belonging survey (averages only) |

## Commands

```bash
npm install
npm run dev      # local dev server; /api is proxied to the deployed backend
npm run deploy   # build + deploy everything to AWS
```

`npm run deploy` creates anything missing and updates the rest:

- DynamoDB table
- IAM role (least privilege)
- Lambda
- HTTP API (throttled)
- S3 bucket
- CloudFront distribution, with the `/api/*` route

Resource IDs are saved in `deploy.config.json`, and secrets in `deploy.secrets.json`. Both files are gitignored, so keep them on the machine you deploy from. Without them, a deploy creates a fresh set of resources. Requires the AWS CLI signed in (`aws configure`).

## Settings

| What | How |
|---|---|
| Coordinator access code | Generated on the first deploy and saved in `deploy.secrets.json` (gitignored). To change it: `H2H_COORDINATOR_CODE=new-code npm run deploy` |
| Allowed emails | Any email by default. To restrict: `H2H_ALLOWED_EMAIL_SUFFIXES=@uni.ac.lk npm run deploy` (comma-separated; `.ac.lk` allows any subdomain) |
| Pickup point name and hours | `pickup.*` in `src/locales/*.js` |
| Item catalogue | `backend/src/catalogue.js` (shared by the frontend and the API) |

**Do not lose `deploy.secrets.json`.** If the token secret changes, everyone has to sign in again and loses access to their previous items.

## Known limitations

- **No email verification.** Anyone can sign in with any address string. A one-time code by email (Amazon SES or Cognito) is the next step.
- The Sinhala and Tamil translations should be reviewed by native speakers.
- Because CloudFront serves `index.html` for 403/404 responses (needed for page links), the API uses 400/401/409 and never 403/404.
