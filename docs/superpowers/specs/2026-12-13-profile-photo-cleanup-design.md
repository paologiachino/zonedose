# Profile photo of a deleted account: design

Approved by Paolo on 2026-12-13. It applies to the photo what `2026-12-13-garmin-account-cleanup-design.md` does for the Garmin data.

## Goal

Deleting a user deletes their photo, or neither goes. Before, the cleanup used a connection of its own, ahead of Orchard's commit: if that commit failed the user stayed without the photo, and until it happened an upload could store a photo for an account about to disappear.

## Approaches

1. **Orchard's transaction and the lock on the user (chosen),** as for the Garmin data.
2. A separate connection after the commit. If that step fails, a photo without a user stays.
3. A copy of the lock in each module. A safety rule in two copies can drift apart, so `AccountLock` and `AccountDeletedException` move to `Zonedose.Accounts`, which `Zonedose.Garmin` already references.

## Behaviour

- An upload that reaches the database first finishes, and its photo is deleted with the account. One that comes second waits for the outcome and, if the account is gone, is refused: `401`, the answer every later request of that person gets.
- The photo and the Garmin data share the transaction. If either cannot be deleted, the account, the photo and the Garmin data all stay: YesSql remembers a cancellation for the whole session, so a handler that runs after it cannot commit its part.
- Orchard swallows what a handler throws, so its admin can still report the user as deleted; the error is in the log and the user is still in the list.

## Tests

`ProfilePhotoTests`: an upload during an uncommitted deletion, a photo for a deleted account, and a deletion refused by either table.
