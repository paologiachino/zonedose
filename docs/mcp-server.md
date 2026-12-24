# MCP server (planned)

A server that gives Claude and other agents a person's own Zonedose data, on top of the same API. Not started: these are the principles and tools planned in Sportlab, kept here because that repository is about to be archived.

## Principles

- Read-only at first.
- One personal token per user, with expiry and revocation; only its hash is stored in the database.
- Every request sees only the data of the user the token belongs to.
- An account that is pending or disabled cannot use it.

## Planned tools

- Activities by period and sport, and the detail of one activity.
- Daily metrics (HRV, sleep, heart rate, readiness).
- Training load trend.
- Achievements, personal records and goals with their progress.
