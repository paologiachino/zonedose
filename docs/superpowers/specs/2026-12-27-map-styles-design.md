# Map styles: design

Date: 2026-12-27 · Status: approved by the owner on 2026-12-27

## Intent

The owner likes the look of Outdooractive's map: relief, contour lines, paths. Every map
of Zonedose (activities, planned routes, segments) gets a choice of styles.

## Approaches

| Approach | For | Against |
|---|---|---|
| Outdooractive's own map | The look asked for | Its API is for businesses only, and needs their approval before publishing |
| **Maptoolkit and OpenTopoMap** (chosen) | Free, no account and no key; Maptoolkit is the nearest in look, with a winter map | No guarantee that they stay up |
| Thunderforest, MapTiler | Good outdoor maps | An account, a key in the page, a monthly limit |
| Drawing our own style over free vector tiles | No terms but OpenStreetMap's | Days of work, and the contour lines to compute |

## What there is

- A menu on the map, beside "3D": **Standard** (OpenStreetMap, as before and still the first
  one), **Escursioni**, **Bici**, **Inverno** (Maptoolkit), **Topografica** (OpenTopoMap).
- One choice for every map, kept in the browser.
- Track, stations, popovers, zoom and 3D are the same on each. The shading Zonedose adds in
  3D is only for Standard: the others have their own.
- A style that cannot be loaded leaves the map as it is, and says so.

## Terms (read on 2026-12-25)

- Maptoolkit, [Community License](https://www.maptoolkit.org/tos): open-source projects that
  are not a commercial service may use it, which is Zonedose's case; consumers may not. The
  owner chose it knowing this. Its logo (24 px at least) and its credit are always visible,
  and nothing may cover them.
- OpenTopoMap: CC-BY-SA, with the credit. Volunteers' servers: they ask not to overload them.
- As with OpenStreetMap, the provider sees which area is displayed, never the track. Nothing is
  asked of a provider until its style is chosen.
