# Google sign-in: OAuth client setup

Zonedose signs people in with Google. The application needs an OAuth client created in Google Cloud: its **client ID** and **client secret** go into `ZONEDOSE_GOOGLE_CLIENT_ID` and `ZONEDOSE_GOOGLE_CLIENT_SECRET`. This is done once per environment, by hand, in the Google Cloud console. The flow in the code is described in [decision 0001](decisions/0001-auth-model.md).

The Google Cloud project was made for Sportlab and is still the one in use, with two Zonedose clients: one for development, on `localhost` (renamed from `sportlab development` on 2026-12-25, same ID and secret), and `zonedose production`, for the production server. The project still has Sportlab's name: do not delete it. Create new clients the same way when needed: [In the Google console](#in-the-google-console).

## Clients and redirect URIs

One OAuth client per environment, of type **Web application**, with no JavaScript origins (the browser never talks to Google with the client ID; the exchange happens on the server).

| Environment | Authorized redirect URI |
| --- | --- |
| Development, through the Angular server (the usual way) | `http://localhost:4200/api/auth/google/callback` |
| Development, Orchard alone | `http://localhost:8080/api/auth/google/callback` |
| Production | `https://<site hostname>/api/auth/google/callback`, for example `https://zonedose.example.com/api/auth/google/callback` |

The redirect URI is built from the host the browser used, so it must match the console **exactly**: scheme, host, port, path, no trailing slash. Behind the reverse proxy the forwarded scheme must reach the application: set `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true`, and let the proxy keep the browser's host.

Scopes: `openid`, `email` and `profile` (Google's defaults for this client), nothing else. From Google the application keeps only the account id (`sub`), the verified email address and the display name; it stores no Google token. The address of the account's photo is kept only in the server-side session, and the photo is fetched only when the person asks to use it as their profile photo.

## In the Google console

Google's console changes often: the names below are those of the **Google Auth Platform** pages. If a label differs, look for the same setting nearby.

1. **Project**: at https://console.cloud.google.com/, one project for all the environments. Sign-in needs no billing account. A dedicated Google account keeps the project independent of a personal address.
2. **Branding** (the consent screen):
   - the app name;
   - the support email, shown to everyone who signs in: an address you are happy to show;
   - no logo: it would start Google's brand verification, which is not needed;
   - under the authorized domains, the domain of the production site (`localhost` needs no entry).
3. **Audience**: user type **External**. While the status is **Testing**, only the accounts listed under **Test users** can sign in; publish it before other people use the site. The scopes are not sensitive, so publishing needs no review, and a new account can do nothing until an administrator approves it.
4. **Data access**: `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`, nothing else.
5. **Clients**, once per environment: type **Web application**, no JavaScript origins, the redirect URIs of the table above. Copy the client ID and the secret at once into your password manager: the console may show the secret only once.

Separate clients keep the production secret off the development machine, and a leaked secret is revoked for one environment only. A change to the redirect URIs can take a few minutes to apply.

To change a secret: add a new one to the client, put it in the environment's configuration, restart the application, then disable and delete the old one. Open sessions stay valid, since they do not use Google's tokens.

## Configure

In `.env` at the repository root (never committed):

```sh
ZONEDOSE_GOOGLE_CLIENT_ID=<client ID of the development client>
ZONEDOSE_GOOGLE_CLIENT_SECRET=<its secret>
ZONEDOSE_ADMIN_EMAIL=<the Google address that becomes the first administrator>
```

Then restart the application:

```sh
docker compose up -d --force-recreate web
```

Then start the frontend (`cd frontend && npm start`) and open `http://localhost:4200`. The Angular development server forwards `/api` to Orchard on port 8080 and keeps the browser's host, so Orchard builds the redirect URI `http://localhost:4200/api/auth/google/callback` and Google sends the browser back through the Angular server.

Without the frontend, `http://localhost:8080/api/auth/google/login` works too if the `8080` redirect URI is registered; after Google the browser lands on `http://localhost:8080/`, a 404 since the site host serves the API only, but `http://localhost:8080/api/auth/me` then answers with the account.

Without a client configured, `/api/auth/google/login` redirects to `/login?error=unavailable`. The automated tests never call Google: they use a fake Google (`tests/Zonedose.Web.Tests/FakeGoogle.cs`).

## When the sign-in fails

| What you see | Likely cause |
| --- | --- |
| Google's `Error 400: redirect_uri_mismatch` | The address differs from the one registered on the client: `http` or `https`, `localhost` or `127.0.0.1`, port, trailing slash, or the client of another environment. |
| Google's `access_denied`, "app is being tested" | The status is **Testing** and the account is not under **Test users**. |
| `/login?error=unavailable` | The client is not configured, or the application cannot reach Google. |
| `/login?error=cancelled` | The person pressed **Cancel** on Google's page. |
| `/login?error=unverified_email` | The Google account has no verified email. |
| `/login?error=disabled` | An administrator disabled the account. |
| `/login?error=failed` | Anything else, such as a wrong client secret, cookies blocked, or an email that another account already uses. |
