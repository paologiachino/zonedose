# 0003: Garmin sync placement

Status: accepted (2026-12-05): the official Garmin Connect Personal API, see the update below

## Context

The plan assumed an existing Python sync to keep. There is none: Garmin keys and sync (Sportlab backend step 3) were never started. So the choice is not "keep or rewrite" but "where to write it". The spike showed that a module can own relational tables with PostGIS and RLS, and that Orchard runs with a data-only role.

## Decision

Write the sync as part of the Zonedose Garmin module in .NET (a background task plus the module's tables), **if** the access is through Garmin's official developer APIs (OAuth, REST, push notifications): those are language-neutral HTTP and fit a .NET background task and endpoint.

Fallback, only if access depends on a Python-only library (unofficial Garmin Connect clients): a separate Python worker, with its own data-only database role, writing to the module-owned tables directly with `zonedose.user_id` set per transaction, so RLS still applies. It would not go through the module's HTTP API (extra auth for little gain).

## Consequences

- One language and one deploy unit in the common case; Garmin keys encrypted with ASP.NET data protection, never logged.
- Before phase 5: confirm which Garmin API is available to the project, and its terms for multi-user use.
- The MCP server (not started) can read through the same module API later.

## Update (phase 5, 2026-12-05)

Garmin access is the official **Garmin Connect Personal API** (developer.garmin.com, Garmin Connect Developer Program, "Personal"), so the sync is written in .NET in the Zonedose Garmin module, as decided above. What the API implies:

- Each person creates a **personal API key** on Garmin Connect (Settings, Personal API Key) and gives it to Zonedose. The key expires after 30, 90, 180 or 365 days, as the person chooses; Garmin emails them about a week before. It can be revoked there at any time.
- The key is exchanged for an **access token** valid 24 hours (`POST https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token`, header `Authorization: ApiKey <key>`); there are no refresh tokens, a new token is simply requested.
- Delivery is **pull only**: the module polls the activity, health and profile endpoints. No public webhook is needed, which fits a site that the Internet cannot reach.
- The Personal API is for "personal use", each person with their own data, "not for commercial applications serving multiple end users". Zonedose fits while every user brings their own key and the site is not commercial; a public Zonedose would need the Business program (OAuth, push, approval) instead.
- The key is stored encrypted with ASP.NET data protection in a module table with `user_id` and RLS, never returned by the API and never logged. The access token is not stored: it is requested when a sync runs.

The fallback (a separate Python worker) is not needed.
