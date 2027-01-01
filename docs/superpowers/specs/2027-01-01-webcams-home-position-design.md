# Webcams, Casa and one's position on the maps: design

Date: 2027-01-01 · Status: approved by the owner on 2027-01-01

"My call" marks a choice the owner was told and did not change.

## Intent

While planning, and while looking at a segment or an activity, see what the webcams of Valle d'Aosta
show there; get back to Casa, or to where one is, with one touch.

## Goals

- The webcams of meteo-vda as signs on the maps, with their picture, also as large as the window.
- "Webcam" in the menu of what a map shows, on at first.
- A button that brings the map to the POI of kind Casa, only for who has one.
- In "Pianifica" only, a button that brings the map to where the person is.

## Non-goals

- The events of meteo-vda (ongoing, or ended within 7 days): asked for the same day, for later.
- Following the position while it changes, or keeping it.
- Downloading or keeping the pictures of the webcams.

## Anti-goals

- A picture passed off as live: it can be hours old, and its time is the one written on it.
- Telling a source which webcam a person looks at before they open it.
- A touch on a webcam that adds a point to the route being planned.

## Webcams

- **Where:** "Pianifica", segment and activity (asked for); route detail and "Mappa dei POI" too, as
  they have the same menu (my call). Not on the map of the list of segments, which has no menu.
- **From which zoom:** the one of the POI and of the weather stations (`POI_ZOOM`, 12). From farther
  the menu says "Avvicinati per vedere…", with the webcams too.
- **On at first**, also for who has a choice saved from before there were webcams. Once switched
  off they stay off. What the browser keeps therefore says both what is on and what is off; the old
  form, a list of what is on, is still read.
- **Sign:** the square button of the weather stations, with a camera.
- **Opened:** where the values of a weather station open: name, picture, source with its link,
  "Schermo intero". That is a dialog over the page, closed by × or Esc.
- **Pictures:** 28 are photos, 27 are views offered by their source for an iframe. Only Panoramica
  and Panomax may be in one. The photo is asked for with the current ten minutes in its address, as
  its source lets browsers keep it for a week.
- **No weather service, or no answer:** the menu says so, with "Riprova" in the second case; the
  rest of the map works.

`GET /api/routes/webcams`, beside `/stations` and with its rules: 200, 204 without a weather service,
503 if it does not answer. Webcams without a position are left out. Nothing of the person is sent.

## Casa

- A button with the house, under the others, on every map: "Pianifica", "Mappa dei POI", route,
  segment, activity, list of the segments.
- Only if the person has a POI of kind Casa; of more than one, the latest made (my call).
- It moves the map only. The sign of Casa is there if "I miei POI" is on.

## Position

- A button in "Pianifica" only, as asked for. The browser asks for permission; read once, marked with
  a dot, never sent to Zonedose.
- Without permission, or without a position, a short message says so.
- The reverse proxy in production forbids it today (`Permissions-Policy: geolocation=()`): its
  configuration, in a private repository, must give Zonedose `geolocation=(self)`.

## Approaches for the webcams

| Approach | For | Against |
|---|---|---|
| **1. The server asks meteo-vda for the list; the browser loads a picture from its source when it is opened** (chosen) | As the stations; no CORS; nothing copied | The source sees the IP address of who opens a webcam |
| 2. The browser asks meteo-vda itself | No endpoint | CORS in meteo-vda, and a second address the page depends on |
| 3. The pictures too through our server | The source sees no person | It copies pictures of others, and does not work for the 27 views in an iframe |

## In three pull requests

1. Webcams. 2. Casa and position. 3. The production stack: the permission for the position.
