# Activity visibility — design

Date: 2026-12-08 · Status: approved by the owner (2026-12-08)

## Intent

Step 2 of the four agreed on 2026-12-07 (comparison, visibility, shared
segments, personal segments). Shared cycling segments (step 3) will rank
people's passes against each other, so each activity needs to say whether
other people may see it. This step lays the ground: the flag, the consent, the
rule of what others see, and a decision record on privacy and Garmin's terms.
Nobody sees anyone else's activities yet; the first reader is step 3.

## Goals

- Each activity has a visibility: `private` or `public`.
- Each person gives, or withdraws, an explicit consent to share. Only with the
  consent active is any of their activities visible to others.
- After consent, new activities are public by default (owner, 2026-12-07);
  each one can be made private.
- One backend function decides what others see of a public activity, tested now.
- Decision record `docs/decisions/0004-activity-sharing-privacy.md`.

## Non-goals

- Any page, endpoint or query that shows one person's activities to another
  (step 3 brings the first, the segment leaderboards).
- Audiences other than "every approved account": friends, a list of people,
  groups come later; the design must not block them.
- Access without an account: "public" means approved Zonedose accounts only,
  never anonymous visitors or shared links (owner, 2026-12-08).

## Anti-goals (a failure even if it works)

- Any heart-rate or other health figure reaching another person.
- An activity becoming visible to others without its owner's explicit consent.
- A sync from Garmin resetting a visibility the person chose.
- A pre-ticked consent box.

## What others see of a public activity

Shown (owner, 2026-12-08): name, sport, Garmin type, start time, distance,
durations, speed or pace (grade-adjusted included), elevation gain and loss,
power (average, normalized, maximum, power curve, power zones), cadence,
running dynamics (stride, ground contact, vertical oscillation, vertical
ratio: not health data), and the route on a map. The shared track keeps, point
by point and trimmed like the route, seconds, distance, altitude, speed, power
and cadence (my call: step 3 needs them to time a segment).

Not shown:

- heart rate in any form: average, maximum, zones, along the track (owner);
- figures derived from heart rate or about the body: Training Effect and its
  label, training load, VO2 max, Body Battery, respiration, calories (my call,
  proposed in the conversation and not contested), and Training Stress Score
  and Intensity Factor, which depend on the person's FTP (my call);
- the first and last 200 m of the track (a privacy zone: the start is often
  home). The trimmed track keeps its other measures aligned;
  the start latitude and longitude of the summary and the minimum and maximum
  elevation, computed on the whole activity, are not shown either (my call,
  same).

The function is `SharedActivity.From(...)` in the module (name left to the
builder): it takes what the owner's endpoints read today (the stored activity,
its summary, its track) and returns a new record with only the shown fields.
Tests assert every hidden field is absent, not just null-valued where the
shape allows leaving it out.

## Approaches

1. **A `visibility` column on the activity, and a per-user sharing table**
   (chosen by the owner, 2026-12-08). Small, on the existing tables, and
   extensible: later audiences add their own tables and visibility values.
2. **A generic audience table from the start** (one row per activity and
   audience: everyone, a person, a group). Covers every future case, but it is
   more code and queries for cases that do not exist yet. Not chosen.
3. **Visibility per user only** (all public or all private). Does not allow
   hiding one ride, which the owner asked for. Not chosen.

## Data

- Activities table: `visibility text NOT NULL DEFAULT 'private'` with a check
  `visibility IN ('private', 'public')` (a migration `UpdateFrom3Async` of
  `GarminActivityMigrations`; later audiences widen the check). Existing rows
  become `private`.
- New module table `<prefix>_zonedose_garmin_sharing`, RLS like the others:
  `user_id` (primary key), `consented_at timestamptz` (null: no consent),
  `default_visibility text NOT NULL DEFAULT 'public'`, `updated_at`.
- Activities table: `visibility_chosen_at timestamptz` (null: the visibility
  came from the default). Set by the per-activity switch; "publish all" skips
  activities with it set, so a ride hidden by hand stays hidden (my call: the
  safer reading of "anche quelle passate").
- Sharing table: `consent_version text`, the version of the explanation the
  person agreed to (`1` now). If a later step widens what others see, it bumps
  the version and a consent to an older one counts as no consent (my call:
  GDPR asks to be able to show what was consented to; one column now is
  cheaper than a migration later).
- Effective visibility to others = `visibility = 'public'` **and**
  `consented_at IS NOT NULL` **and** the consent version is current.
  Withdrawing the consent hides everything at once and keeps each activity's
  own choice for a later consent. It is encoded once, as a store method (or SQL
  predicate) tested with the owner's connection.
- Row-Level Security is unchanged in this step: every policy still shows a
  person only their own rows, and no query reads another person's activities
  (my call, from "Solo flag e regole"). RLS filters rows, not columns, so step
  3 must add the cross-user read path deliberately: for example a
  `security_invoker` view exposing only the shown columns, or a new policy, with
  its own database tests. A plain view would run as its owner and bypass RLS.
- The sync inserts new activities with the user's default visibility when the
  consent is active, `private` otherwise, and never changes `visibility` on
  update (the upsert's `DO UPDATE` leaves the column alone).

## API

- `GET /api/garmin/sharing`: `{ consented_at, default_visibility }`
  (`consented_at` null without consent, or with a consent to an older
  version).
- `PUT /api/garmin/sharing`: `{ consent: bool, default_visibility }`. Consent
  true sets `consented_at` to now if it was null; false clears it.
- `POST /api/garmin/sharing/publish-all`: makes public every existing activity
  of the user whose visibility was not chosen by hand; 409 without consent.
  Returns how many changed.
- `PATCH /api/garmin/activities/{id}`: `{ visibility }`, sets
  `visibility_chosen_at`; 404 if not the user's,
  422 for an unknown value. Allowed without consent (the choice is stored and
  takes effect with the consent).
- `visibility` added to `GarminActivityOut` (list, detail, similar).
- A Bruno request for each new endpoint.

## Frontend

- Garmin page (`/garmin`), a "Condivisione" section:
  - an explanation of who sees what (approved Zonedose accounts; route without
    the first and last 200 m, power, distance, time; never heart rate or health
    data) and that Garmin data is used under each person's own Personal API key;
  - a consent checkbox, not ticked, saved by a button; once given, the date and
    a "Ritira il consenso" button;
  - the default visibility for new activities (public or private);
  - "Rendi pubbliche anche le attività già sincronizzate" (with a confirmation
    saying that activities made private by hand stay private).
- Activity page: "Pubblica" / "Privata" switch; without consent a note that it
  takes effect once sharing is enabled, with a link to `/garmin`.
- Activity list: a lock icon (with text for screen readers) on activities whose
  own visibility is private; without consent, a line above the list says
  sharing is off and nobody sees them, with a link to `/garmin` (my call: the
  lock keeps meaning the activity's own choice, the line covers the consent).

## Decision record 0004 (content)

- Health data: heart rate and derived figures are special-category data
  (GDPR article 9); sharing them needs explicit consent; Zonedose does not
  share them at all.
- Location: the route can reveal home; the 200 m privacy zone.
- Privacy by default (article 25): nothing is shared without an explicit,
  not pre-ticked consent; withdrawal hides everything at once.
- Proof of consent: its date and the version of the explanation agreed to.
- No cross-user reads yet; RLS unchanged, and step 3 must add a column-limited
  read path.
- Audience: approved accounts only, the site being on a private network only today.
- Garmin's Personal API: Garmin's FAQ says it is for individual users' own data
  and "not intended for commercial applications serving multiple end users".
  Zonedose is not commercial and each person uses their own key. The binding
  terms are accepted on Garmin Connect when a key is created and were not read
  for this record: **open point** for the owner to read and record before step 3
  makes shared data visible. A public Zonedose would need the Business program.

## Delivery

Two pull requests to `staging`:

1. Backend: migration, sharing table and store, sync default, endpoints,
   `SharedActivity` function with tests, Bruno requests, decision record 0004,
   this design and the plan.
2. Frontend: sharing section on the Garmin page, switch on the activity page,
   lock in the list.

## Left to the builder

- How the privacy zone is cut (by the track's distance array, or by geometry
  when distance is missing), as long as no point within 200 m of the start or
  the end along the track is shown.
- Names of classes, records and components.
