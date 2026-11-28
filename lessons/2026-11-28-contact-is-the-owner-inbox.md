# The contact address is the owner's inbox

## What

The owner asked whether support@reely.space reached booogado@gmail.com. It did not. Email
Routing delivered fine (15 forwards in 30 days, SPF/DKIM/DMARC passing), but the catch-all and
the support rule both forwarded to a Yahoo inbox, while Pro mail and its Gmail filters live in
Gmail. The owner asked for the direct address. `SUPPORT_EMAIL` is now `PRO_EMAIL`, so every page
shows booogado@gmail.com: support, privacy, terms, press, DMCA, footer, account and the
Organization JSON-LD. support@reely.space still forwards, so old links still arrive, and the
Cloudflare account alerts stay on it.

## Mistakes

- The comment in `config/support.ts` said Email Routing forwarded "to a real mailbox", and
  nobody had checked which one. Read the routing rules and the delivery log with the API
  (`/zones/:id/email/routing/rules`, GraphQL `emailRoutingAdaptive`) before saying mail works.
- `scripts/cf-alerts.mjs` said it was "kept in sync with SUPPORT_EMAIL". That stopped being true
  today on purpose, and the comment now says why.

## What worked

- One constant behind every surface. The change was one line plus comments.

## Rules

- "Is the email working?" is two facts: where it forwards (the rules), and whether it arrives
  (the delivery log). Check both.
