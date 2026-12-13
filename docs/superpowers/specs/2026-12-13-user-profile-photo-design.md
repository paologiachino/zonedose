# Profile page with a photo

Approved by the owner on 2026-12-13. Two pull requests: the backend, then the pages.

## Intent

One page for what belongs to the person: the Garmin connection that exists
today, and a profile photo. The photo comes from their Google account or from
a file on their computer, can be zoomed and moved before it is saved, and
takes the place of the initial wherever the site shows the person.

## Goals

- `/profile` ("Profilo") holds the photo, the Garmin connection and the
  sharing consent.
- Zoom and move work with mouse, touch and keyboard.
- The photo can be changed and removed; removing deletes it from the database.

## Non-goals

- Showing the photo to other people. Only its owner sees it. A wider audience
  needs its own decision, as decision 0004 did for activities.
- Editing the name or the email address: they come from Google.
- Keeping the original to crop it again later.
- Rotation, filters, taking a photo with the camera.

What would make it a failure even if it worked: a photo's GPS position reaching
the server, or one person being able to read another's photo.

## Approaches

- **Crop in the browser, check on the server** (chosen): the browser sends only
  the cropped square; the server decodes it and writes a new image. The
  original, with any GPS position in it, never leaves the computer. To change
  the framing the person picks the photo again.
- Crop on the server, from the original and the coordinates: one place does the
  work, but uploads are heavier, the server opens large unknown files, and it
  receives the metadata.
- Keep the original and crop on display: easy to adjust later, but it is one
  more piece of personal data to keep.

## What the person gets

```
Account / Profilo
┌────────────────────────────────────────────┐
│ (photo)  Name · email                      │
│ [Scegli dal PC] [Usa foto Google] [Rimuovi]│
├────────────────────────────────────────────┤
│ Garmin: key, sync                          │
│ Sharing                                    │
└────────────────────────────────────────────┘
While cropping: round frame, [−] ───●─── [+], [Annulla] [Salva]
```

- "Rimuovi" shows only when there is a photo, and asks for confirmation.
- Both sources open the same crop editor. Nothing is saved before "Salva".
- The sidebar shows the photo in the circle that has the initial today, and the
  circle and the name link to the profile. With no photo, or if it fails to
  load, the initial stays.
- `/garmin` redirects to `/profile`; every link to it inside the site is
  updated. In the menu "Profilo" takes the place of "Garmin".

### The crop editor

Ours, with no new library. The photo always covers the frame, so there are
never empty edges. Zoom goes from "just covers" to 4 times that.

| Input | Move | Zoom |
| --- | --- | --- |
| Mouse | drag | wheel |
| Touch | one finger | two fingers |
| Keyboard, on the frame | arrows | `+` and `-` |
| Always visible | | slider, `−` and `+` buttons |

The frame is round, as the photo will look; the saved image is the square
around it. Files: JPEG, PNG or WebP, up to 20 MB, checked in the browser; a file
the browser cannot open gives a message. The browser applies the orientation
stored in the file, so phone photos are upright.

## Backend

In `Zonedose.Accounts`, for active accounts only, like the Garmin key.

| Endpoint | Answer |
| --- | --- |
| `GET /api/profile/photo` | the JPEG; 404 with no photo |
| `PUT /api/profile/photo` | body: the image itself; `200 {"version": "..."}` |
| `DELETE /api/profile/photo` | 204; 404 with no photo |
| `GET /api/profile/photo/google` | the Google photo, for the crop editor; saves nothing |

- `GET /api/auth/me` gains `photo_version` (null with no photo). The page knows
  whether there is a photo without asking for it, and uses the version in the
  image address, so a new photo shows at once.
- Headers of both images: `X-Content-Type-Options: nosniff`. The saved photo
  has `Cache-Control: private, no-cache` and an `ETag`: the browser may keep it
  but asks each time, so after a sign-out it is not shown to the next person.
  The Google photo has `no-store`.

### Storage

Table `zonedose_profile_photos` (tenant prefix as usual): `user_id` primary
key, `image bytea`, `version text`, `updated_at`. Row-Level Security with the
same policy as the Garmin key. One row per person, so a new photo replaces the
old one. Expected size is some tens of KB each, which barely changes the
backups. A removed photo stays in the backups already made until they expire.

When an Orchard user is deleted, an `IUserEventHandler` deletes the photo.
Disabling an account keeps it, as it keeps everything else.

### Checking an image

The same function treats uploads and Google photos. It uses SkiaSharp (MIT), a
new dependency the owner chose on 2026-12-13. The first version of this design
named ImageSharp, which Orchard already brings in: used directly, its release
builds need a licence key, free for open source but expiring.

1. Body over 2 MB: 413.
2. Only the JPEG, PNG and WebP decoders are registered, whatever the declared
   content type says. SVG, GIF and anything else: 422.
3. The size is read from the header before decoding: more than 2048 pixels on a
   side is 422, so a small file cannot unpack into a huge image. Only the first
   frame is decoded, and an incomplete file is refused.
4. The pixels are drawn on white as a new 512×512 JPEG, with no EXIF, XMP, IPTC
   or colour profile. The bytes received are never stored.

### The Google photo

- The sign-in already asks for the `profile` scope, and Google lists `picture`
  among its claims. Whether it really arrives is checked with a real sign-in in
  development; when it does not, the person gets a message.
- The address is kept in the server-side session, not in the account: it
  disappears with the session. Sessions opened before this version have none:
  404, and the page says to sign out and in again.
- The photo is fetched only when the person presses the button.
- The browser never sends an address. The server accepts only `https`, default
  port, host `lh` plus digits `.googleusercontent.com`. A wider
  `*.googleusercontent.com` would include other people's Google Cloud machines.
- No redirects, 5 seconds, 2 MB, then the checks above. Any failure is 502, and
  the address is never logged.

## Tests

- Backend, on the real database: who may call; save, read, replace, remove; RLS
  between two people; metadata with a GPS position gone from the result; SVG,
  GIF, junk, too many bytes and too many pixels refused; headers and `ETag`;
  deletion with the account. Google through `FakeGoogle`: photo present,
  absent, wrong host, redirect, too large, slow. Images are generated in the
  tests.
- Frontend: the crop arithmetic as plain functions; the editor with each input;
  the page's messages; the sidebar with and without a photo; the redirect.
- By hand: the page on synthetic data at desktop and phone width.

## Documentation

`docs/google-oauth.md` (what is kept from Google), `docs/operations.md` (photos
are in the database dump), `frontend/README.md`, and a Bruno request for each
endpoint.

## Left to the builder

Names of classes and files, exact texts, styling within the current look.

## Noticed, not part of this

Deleting an Orchard user does not delete that person's Garmin data.
