# 0004: Activity sharing and privacy

Status: accepted (2026-12-08), with one open point: Garmin's Personal API terms (below)

## Context

Shared cycling segments with leaderboards between people come next (phase 5). They need each activity to say whether other people may see it. Activities hold health data: heart rate and the figures Garmin derives from it are special-category data under GDPR article 9, and a route usually starts and ends at home. Today the site answers on the home LAN and VPN only, and every account is approved by the administrator. The design is in [the activity visibility design](../superpowers/specs/2026-12-08-activity-visibility-design.md).

## Decision

- **Visibility per activity**: `private` or `public`. Later audiences (friends, a list of people, groups) add their own values and tables; nothing here blocks them.
- **Audience**: "public" means the other approved Zonedose accounts, never anonymous visitors or shared links.
- **Explicit consent** (article 9, and privacy by default, article 25): nothing is shared before a person ticks a consent box that is never pre-ticked. After consent new activities are public by default and each can be made private; activities synced before stay private unless the person publishes them, and publishing all skips those made private by hand. Withdrawing the consent hides every activity at once and keeps each activity's own choice for a later consent.
- **Proof of consent**: the date and the version of the explanation agreed to (`1`). If a later step widens what others see, it bumps the version and older consents stop counting until given again.
- **Health data is never shared**, with or without consent: no heart rate in any form, nor calories, Training Effect, training load, VO2 max, respiration, Body Battery, Training Stress Score or Intensity Factor (they depend on the person's FTP). Power, speed, cadence, running dynamics, times, distance and elevation gain are shared: they describe the performance, not the body.
- **Location**: the first and last 200 m of the track are cut, and the start position and the minimum and maximum elevation (computed over the whole activity) are not shared. Known limit: with a fixed distance, the cut ends of many shared activities ring the home, so its position can be estimated from enough of them. Before the segment step makes tracks visible, the owner decides whether that is acceptable or the zone needs more (a random extra length per activity, or a straight-line radius from the start).
- **One function decides what others see** (`SharedActivity.From` in the Garmin module), tested so that every hidden field is absent.
- **No cross-user reads yet**: Row-Level Security still shows each person only their own rows. RLS filters rows, not columns, so the step that first shows one person's activities to another must add a read path exposing only the shared columns (for example a `security_invoker` view, or a new policy), with its own database tests; a plain view runs as its owner and would bypass RLS.

## Garmin's Personal API terms (open point)

Garmin's FAQ for the Personal API says it is for individual users' own data and "not intended for commercial applications serving multiple end users". Zonedose is not commercial and each person uses their own key ([decision 0003](0003-garmin-sync-placement.md)). Showing one person's Garmin-derived data to another is a step further. The binding terms are accepted on Garmin Connect when a key is created and were not read for this record: the owner reads them and records the outcome here **before** the segment leaderboards make shared data visible. A public Zonedose would need Garmin's Business program instead.

## Consequences

- Two new columns on the activities table (`visibility`, `visibility_chosen_at`) and a sharing table under RLS; the sync never changes a visibility once set.
- The segment step reuses the effective-visibility rule (public, and a current consent) and `SharedActivity`, and adds the column-limited read path.
- Changing what others see means changing `SharedActivity`, its test, the explanation on the profile page (Garmin section) and the consent version together.
