# Photos and Instagram posts on activities and points of interest

Approved by the owner on 2026-12-29. Three pull requests, one at a time.

## Intent

An activity or a place says more with its pictures. The owner asked for photos on both, and for
references to Instagram posts.

## Goals

- One block, "Foto e post", the same in the page of an activity (those without a track too) and in the
  card of one's own POI.
- Add one or more photos from the phone or the computer, with an optional caption; open them large, go
  through them, delete them.
- Add a post or a reel of Instagram: its address and a title. A touch opens Instagram.

## Non-goals

- Showing them to other people, even when the POI is shared or the activity public: others can be in
  the pictures. A choice for each photo may come later.
- Photos on the map where they were taken, videos, importing from Instagram.
- Adding to a place of OpenStreetMap or to a POI of another person: it is saved among one's own first.
- Adding or deleting on the full screen map: there the block is only to look at.

What would make it a failure even if it worked: the position of a photo reaching the server, one person
reading the photos of another, or photos left behind after their activity, POI or account is deleted.

## Approaches

Where photos are kept:

- **In the database** (chosen): the same Row-Level Security as the other personal data, already in the
  backup, deleted by the same statement as what they belong to. The nightly dump grows.
- Files on the server: a lighter database, but access control, deletion and backup are a second system
  to build and keep in step.

Posts:

- **Address and title** (chosen): nothing is loaded from Instagram until the person opens it.
- The embedded post: Meta allows it without a key since June 2026, but its script sets advertising
  cookies as soon as it loads, and there is no preview image to show in its place any more. A "show it
  here" button can be added later.

## Data

New module `Zonedose.Attachments` (my call: it needs both the activities and the POIs, and neither
should know of it). Two tables, `zonedose_attachment_photos` and `zonedose_attachment_posts`, with
`user_id` and Row-Level Security.

- Each row belongs to one activity or to one POI, never both (a check of the table).
- The foreign keys are on the person **and** the activity or the POI. The database itself then refuses
  to attach something to what belongs to another person, and deletes with `ON DELETE CASCADE`. Deleting
  the account deletes its activities and POIs, so it needs no handler of its own.
- An activity deleted on Garmin is deleted by the next full sync, with its photos and posts.
- Limits: 10 photos and 10 posts for each activity or POI, 300 photos for each person. Caption 200
  characters, title 100 (lengths and the limit of posts are my call).

## Images

- The browser makes the photo smaller and sends a new image, as for the profile photo: the original
  and its metadata stay on the device.
- The server accepts JPEG, PNG and WebP up to 2 MB and 2048 pixels a side, and draws a new JPEG at most
  1600 pixels a side, plus a 320 pixel square for the grid. Estimated at 0.4 MB each, so at most about
  120 MB for a person.
- An image never changes: another one is another id. Answers are `private, no-cache` with an `ETag`, so
  after a sign-out the next person does not see them.
- A deleted photo stays in the backups already made until they expire.

## Addresses of Instagram

Accepted: `instagram.com/p/…`, `/reel/…`, `/reels/…`, `/tv/…`, with or without the name of the profile
before. Kept as `https://www.instagram.com/p/<code>/`: what follows the `?` can say who shared the link
and is dropped. `instagram.com/share/…` is refused: only Instagram knows which post it stands for.
The server never calls Instagram.

## API

Active users only, each with a Bruno request. `{on}` is `activity` or `poi`.

- `GET /api/attachments/{on}/{id}`: `{"photos": [{"id", "caption"}], "posts": [{"id", "url", "title"}]}`,
  the oldest first. 404 if it is not one's own.
- `POST /api/attachments/{on}/{id}/photos`: the body is the image. `POST …/posts`: `{"url", "title"}`.
- `GET /api/attachments/photos/{id}` and `…/thumbnail`: the JPEG.
- `PUT /api/attachments/photos/{id}`: `{"caption"}`.
- `DELETE /api/attachments/photos/{id}` and `/api/attachments/posts/{id}`.

## Pull requests

1. The module: tables, images, API.
2. "Foto e post" in the page of an activity, and to look at on the full screen map.
3. "Foto e post" in the card of one's own POI. Deleting a POI that has some says so first.

## Testing

Drawn images and made-up addresses only. Database tests with two people: neither reads, changes or
attaches to what is of the other; deleting the activity, the POI or the account leaves no row; no
metadata in what is stored; captions, titles and addresses never in the logs.

## Addendum, 2026-12-29: photos while changing a point

The form that changes a point of interest has its photos and posts too, wherever it is opened: in the list "I miei POI", on the card, and over the full screen map. They are saved at once, apart from the form. The card over a full screen map stays only to look at.
