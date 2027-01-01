# Points of interest on the maps: design

Date: 2026-12-27 · Status: approved by the owner on 2026-12-27

"My call" marks a choice the owner has not made: approving this document confirms it.

## Intent

The owner wants to look at the map with the places worth going to, keep their own, and plan
routes through them. Later, to find in an activity the ones it went by, with pictures and
links to Instagram posts.

A point of interest (POI) is a place of its own: it belongs to no route, and need not be on one.

## The whole, in three steps

1. **POIs on the maps of the routes** (this design).
2. **In activities**, only when switched on: the POIs the track went by, with kilometre and time.
3. **Pictures and Instagram links** on a POI met in an activity; viewpoints, crossroads and forks
   as further kinds.

Steps 2 and 3 get a design of their own. What this one owes them is under "Left open for later".

## Goals of step 1

- Switch POIs on, explicitly, on the maps of the routes section.
- See the places OpenStreetMap knows, and one's own.
- Save a place: one from OpenStreetMap with a touch, or any place on the map.
- Pass a route being drawn through a POI.
- Look at the map with the POIs without drawing.
- Share a POI with the other people of Zonedose, one by one (asked for by the owner on 2026-12-27).

## Non-goals, for now

Sharing with chosen people or outside Zonedose, changing or commenting the POIs of others, searching a place by name, opening hours or telephone numbers of huts,
importing and exporting POIs, POIs in the GPX, the maps of activities and segments.

## Anti-goals

- A map crowded with places nobody asked for: nothing shows until it is switched on.
- Where a person looks or what they save, told to anyone outside the home server.
- A place shared by mistake: home, above all.
- Losing one's own POIs because OpenStreetMap changed or its server does not answer.

## Approaches for the places of OpenStreetMap

| Approach | For | Against |
|---|---|---|
| **A copy in our database, renewed every month** (my call) | Quick, works when their server does not, tells nobody where one looks | One table and one task more |
| Asking their server at every movement of the map | No copy | It would see the areas a person looks at; slow, and down when it is down |
| Extracting them from the full regional file | No use of a shared server | Hundreds of MB and one more tool, for a few MB of places |

Checked on 2026-12-27 against the public Overpass server:

- Around the Aosta Valley (45.46–45.99 N, 6.79–7.95 E): 149 huts, 58 bivouacs, about 950 passes,
  1,823 peaks, 145 lakes with a name. The answer took under a second.
- Named huts, bivouacs, passes and peaks in the wider area below: 16,807.
- [Its rules](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) ask for less than
  about 10,000 requests and 1 GB a day. This is one request a month.

## The kinds

| In the page | In OpenStreetMap |
|---|---|
| Rifugi e bivacchi | `tourism=alpine_hut`, `tourism=wilderness_hut` |
| Colli | `natural=saddle`, `mountain_pass=yes` |
| Cime | `natural=peak` |
| Laghi | `natural=water` with `water=lake` |

- Only places with a name (my call): the others say nothing on a map.
- One's own POI has one of these kinds, or "Destinazione", the first one offered for a place
  that comes from the map and not from OpenStreetMap.
  Since 2026-12-29 also "Panorama" (`viewpoint`), only for one's own: not read from OpenStreetMap.
- Area (my call): 44.0–46.6 N, 6.6–9.3 E, so the Aosta Valley, most of Piedmont, western Liguria and
  Lombardy, the nearby Switzerland and France. It is inside what the routing engine knows.

## On the maps

A button **"POI"** on the map opens a small panel. Everything is off the first time; the choice is
remembered in that browser, like the style of the map (my call).

```
┌ mappa ───────────────────────────────┐
│ [Topografica ⌄] [POI ⌄]          [+] │
│                ┌───────────────────┐ │
│                │ ☑ I miei POI      │ │
│                │ ☐ Condivisi       │ │
│      ▲         │ ☑ Rifugi e biv.   │ │
│   ⌂      ★     │ ☐ Colli           │ │
│                │ ☐ Cime            │ │
│                │ ☐ Laghi           │ │
│                └───────────────────┘ │
└──────────────────────────────────────┘
┌──────────────────────────────────────┐
│ Rifugio di esempio · 2.580 m         │
│ [Passa di qui] [Salva tra i miei]    │
└──────────────────────────────────────┘
```

- One's own are coral stars, those shared by others navy stars, those of OpenStreetMap navy signs,
  one for each kind.
- From far away, close ones are gathered in a circle with their number.
- A touch on a sign opens its card **under** the map, as the menu of a point: on a phone it would
  cover the map.
- Three maps have it: the one to draw on, the one of a planned route, the new one below.

### While drawing

- A touch on a POI opens the card and **adds no point**. "Passa di qui" adds one there, at the end
  of the route; it can then be dragged to its place in the list. "Annulla" takes it away.
- Where no path gets there, as on many peaks, the page offers the straight line, as today.
- The menu of a point gains "Salva come POI" (my call).

### The map of the POIs

New page `/routes/map`, from the button **"Mappa dei POI"** in Percorsi (my call: the list of routes
has no map today).

- The same map and panel. A touch on an empty place offers "Salva un POI qui".
- Below, the list of one's own POIs: centre on the map, edit name, kind and note, delete (asked first).

## Sharing with the other people

- Every POI is born **private**. "Condividi" in its card, or in the list, shows it to the other approved
  people of Zonedose; "Rendi privato" takes it back at once.
- Before the confirmation the page always says, in one line, what the others will see and not to
  share one's home (my call).
- The others see name, kind, place, altitude and **who shares it**. The note stays with its owner
  (my call): it is where one writes for oneself.
- They tick "Condivisi" to see them. They can pass a route through one, and "Salva tra i miei": a copy
  of their own, private, which stays if the original is taken back or deleted (my call).
- Only the owner changes or deletes it. With the account disabled its POIs are hidden; with the
  account deleted they are deleted.

It is the first data of a person that Zonedose shows to another: activities have the choice, but
nothing reads those of others yet ([decision 0004](../../decisions/0004-activity-sharing-privacy.md)).
The open point there, Garmin's terms, does not concern POIs: nothing in them comes from Garmin.

## Data

Two tables, in a new module `Zonedose.Places` (my call: activities will need it too, and they
should not depend on the routes).

**One's own**: name, kind, note, place, altitude if known, reference to OpenStreetMap if it came
from there, date.

- Personal data: `user_id`, Row-Level Security, account lock on insert, deleted with the account.
  A column says if it is shared, no by default.
- Row-Level Security filters rows, not columns: the others read through a separate path that has the
  shared rows and only the columns above, without the note. Writing stays with the owner alone.
- A copy, not a link: if the place changes or disappears in OpenStreetMap, one's own stays.
- Saving the same OpenStreetMap place twice gives the one already saved.
- Limits (my call): 1,000 for each person, 100 characters for the name, 1,000 for the note.

**Of OpenStreetMap**: reference, kind, name, altitude, place. Nobody's data, so no `user_id`.

- Renewed once a month by a task of the application, and at the first start. In one transaction:
  the old ones stay if the server does not answer, or if there are fewer than half of before.
- The request names only the area and the kinds. No name of the project or address in it.
- `ZONEDOSE_PLACES_URL`, empty by default: no copy, only one's own POIs. Development and CI stay so.
- The licence of the data (ODbL) asks to name the source: the maps already say "© OpenStreetMap", and
  the card says it too. Nothing of the data is in the repository.

## API

Active users only, each with a Bruno request:

- `GET /api/places`: all the places of OpenStreetMap in one answer, compressed, with an `ETag`; 204 when
  there are none. The page asks for it when the first kind is ticked. One file for everybody, so
  that no request says where a person is looking. Estimated at under 1 MB, to be measured.
- `GET /api/poi`, `POST /api/poi`, `PUT /api/poi/{id}`, `DELETE /api/poi/{id}`: one's own, with
  `shared`.
- `GET /api/poi/shared`: those of the others, with the name of who shares them.

## Left open for later

- The kind is a word in a column, not a type of the database: viewpoints and forks are more words.
- Step 2 looks for POIs near a track: both tables have a spatial index.
- Step 3: pictures and Instagram links go in tables that refer to one's own POI and to the activity.
  My idea for the links is to keep the address and a text, and open Instagram on a touch. Showing
  the post inside the page means loading it from Instagram, which then knows who looks: its terms
  and the privacy are to be checked then.

## Testing

Synthetic places and a fake server: no test calls OpenStreetMap. Database tests with two people:
private POIs and notes are never seen by the other, who can change nothing. Pages tried at 375 px and on a
desktop width, with the whole number of places, to see that the map stays quick on a phone.

## Left to the builder

Names, drawing of the signs, from which zoom each kind shows, wording of the messages.
