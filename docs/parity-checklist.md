# Sportlab parity checklist (phase 7)

What Sportlab does, where Zonedose does it, and what is left to check before Sportlab is retired. Compared on 2026-12-24: `sportlab` `main` at `7501315` against `zonedose` `main` at `f339fa7`.

Sportlab stopped at Google sign-in, sessions and user administration: it never had sports data, and nothing answers at `sportlab.lacrete.casa` or `sportlab-staging.lacrete.casa`. Everything about Garmin exists only in Zonedose and is not a matter of parity.

How to use it: section 1 is covered by the automated tests, nothing to do. The owner ticks section 2; section 3 is accepted. When both are complete, section 5 can start.

## 1. Covered by automated tests

They run in CI on every pull request. Backend tests are in `tests/Zonedose.Web.Tests`, frontend tests next to the code in `frontend/src/app`.

| Sportlab | Zonedose | Tests |
| --- | --- | --- |
| Google sign-in; a new account is pending | same endpoints and redirect path | `AuthTests` |
| The `ADMIN_EMAIL` account is created as an active administrator | `ZONEDOSE_ADMIN_EMAIL` | `AuthTests` |
| A sign-in never changes status or role; the identity is Google's `sub` | same | `AuthTests` |
| Unverified email, wrong state and "Cancel" go back to `/login?error=...` | same codes, plus `disabled` | `AuthTests`, `login.spec.ts` |
| HttpOnly, `SameSite=Strict` session cookies | one cookie, session kept on the server | `AuthTests` |
| Sessions: 30 days sliding, 90 days at most | same | `SessionLifetimeTests` |
| Logout ends the session on the server | same; a copied cookie stops working at once | `AuthTests` |
| `X-Requested-With` needed on state-changing requests | same | `AuthTests`, `csrf.interceptor.spec.ts` |
| No email in the logs | same | `AuthTests` |
| List users and filter by status | same | `AdminUsersTests` |
| Approve, disable, promote, demote, with 403, 404 and 409 answers | same | `AdminUsersTests` |
| Disabling a user ends their sessions | same | `AdminUsersTests` |
| The last active administrator cannot be removed, even by two at once | same | `AdminUsersTests` |
| The application's database role cannot change the schema | same, plus Row-Level Security on personal data | `SetupTests` |
| Every endpoint has a Bruno request | same | `BrunoCollectionTests` |
| Pages for signed out, pending, active and administrator; silent session refresh | same | `guards.spec.ts`, `refresh.interceptor.spec.ts`, `admin-users.spec.ts` |

## 2. To check by hand on `https://zonedose.lacrete.casa`

These need a browser and real Google accounts. Use a second Google account that Zonedose does not know yet.

The owner did the first nine on 2026-12-24 and the last on the morning of 2026-12-25, all as described.

- [x] **Sign-in**: the owner signs in with Google and lands on the dashboard.
- [x] **Cookie**: in the browser's developer tools the session cookie is named `__Host-zonedose_session` and is marked Secure, HttpOnly and `SameSite=Strict`. The tests cover only the development cookie, which has no `Secure`.
- [x] **Cancel**: pressing "Cancel" on Google's page goes back to the login page with a message.
- [x] **New account**: the second account signs in and sees the waiting page, and no other page opens.
- [x] **Approval**: the administrator sees it under pending users and approves it; after a reload the second account enters the site.
- [x] **Role**: the administrator promotes the second account, which now sees the user administration, then demotes it.
- [x] **Last administrator**: with a single administrator left, demoting or disabling them is refused with a readable message. (By hand only the demotion, so as not to risk a lockout; disabling is covered by `AdminUsersTests`.)
- [x] **Disable**: the administrator disables the second account while it is signed in. Its next action leads to the login page, and a new sign-in is refused with the "disabled" message.
- [x] **Two tabs**: with two tabs open, logging out in one signs out the other at its next action.
- [x] **After a day**: the owner comes back the next day and is still signed in.

Already checked from the LAN on 2026-12-24, signed out: the site and `/api/health` answer 200; `/api/auth/me` and `/api/admin/users` answer 401; a `POST` without `X-Requested-With` answers 403; the sign-in redirects to Google with PKCE, `state` and the right redirect URI.

## 3. Differences to accept

All accepted by the owner on 2026-12-24.

- [x] **Same email on two Google accounts.** Sportlab allowed it; Zonedose refuses the second account with the generic "failed" message, because Orchard wants unique emails. It can only happen when an address moves to another Google account, for example one deleted and created again. The way out is to delete the old account first. Now also in [decision 0001](decisions/0001-auth-model.md).
- [x] **Disabled accounts cannot sign in.** Sportlab let them in to a "disabled" page; Zonedose stops them on the login page with a message (decision 0001). The `/disabled` page is still in the frontend, but nothing leads to it any more.
- [x] **Sessions instead of tokens.** No 15-minute access token and no refresh token rotation: the server checks the session on every request (decision 0001).
- [x] **One health check.** `/api/health` replaces `/api/health` and `/api/health/db`, and also reports pending migrations.
- [x] **No Swagger or ReDoc pages.** The Bruno collection documents the API.
- [x] **Other codes for malformed admin requests.** An unknown role answers 409 and a malformed user id 404, where Sportlab answered 422. The frontend never sends either.
- [x] **Three cases Sportlab tested and Zonedose does not**: Google unreachable during the sign-in, Google not configured, and a callback used twice. The first two are handled in the code (`unavailable`); the third relies on ASP.NET's Google handler.

## 4. Planned in Sportlab, never built

Archiving loses no working feature. These plans stay open in Zonedose:

- **MCP server for Claude**, read-only. Its principles and planned tools, written only in Sportlab's `mcp/README.md`, are now in [mcp-server.md](mcp-server.md).
- **Personal goals and achievements**: the Zonedose README lists the goals.
- **Contour lines on the maps**.

## 5. Retirement, after sections 2 and 3

Archiving can be undone; deleting cannot. Each step is the owner's decision.

- [x] Copy the MCP principles (section 4) into this repository: [mcp-server.md](mcp-server.md).
- [x] Close the 12 open pull requests of `sportlab`: 11 from Dependabot, and #43, the staging deploy plan that Zonedose's deploy replaced. The unmerged branch `feature/zonedose-backend` was the frontend change that phase 4 brought here.
- [x] Say in the README of `sportlab` and of `sportlab-infra` that Zonedose replaces them, with a link.
- [x] Archive `sportlab` and `sportlab-infra` on GitHub (`sportlab-infra` has no unmerged work). Done on 2026-12-25; the owner chose not to wait for the "After a day" check, since archiving can be undone.
- [x] On the homelab, remove the `sportlab-postgres` container, its volume `sportlab-db_sportlab_pgdata` and `/opt/sportlab`. The owner stopped the container on 2026-12-25. Checked before that, on 2026-12-24: its databases (`sportlab_staging`, `sportlab_prod`, `postgres`) hold only PostGIS's own tables. Checked again, still empty, then deleted by the owner on 2026-12-25, with its network.
- [x] In Google Cloud, keep the project and the **development client**: Zonedose uses it on `localhost` ([google-oauth.md](google-oauth.md)). Done on 2026-12-25: the owner deleted `sportlab staging`, the only client nothing used.
- [x] Update `CLAUDE.md`, the README and the [migration plan](orchard-migration-plan.md): cut-over done.
