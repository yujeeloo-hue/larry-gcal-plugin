# Google Calendar Plugin for Larry Agent (`gcal`)

View, search, schedule, edit, and RSVP to your Google Calendar events directly inside Larry Agent's Third Pane, with a full suite of Google Calendar MCP tools for the agent.

## Features

- **Google Calendar Third Pane (`aux_pane`)**: Material 3 Light & Dark themes, zh/en i18n, responsive narrow/wide navigation, Schedule/Agenda, Day, Week, and Month views, mini month calendar, multi-calendar visibility toggles, live current-time line, event collision layout, click-to-create slots, Quick Add natural language entry, full event editor (all-day, recurrence, attendees, Google Meet, reminders, 11 Google event colors), event detail drawer with inline RSVP (`Yes` / `Maybe` / `No`), and `ui/update-model-context` event/schedule attachment.
- **Desktop OAuth 2.0 PKCE Loopback Sign-In**: Zero bundled secrets. Supports importing Google Cloud Desktop `credentials.json`, entering Client ID/Secret (or `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` env vars), `calendar` vs `calendar.readonly` scope modes, multi-account switching, automatic refresh token renewal, and direct Access Token sign-in. Credentials are stored atomically with mode `0600` in `${PLUGIN_DATA}/auth.json`.
- **Zero Runtime Dependencies**: Pure Node.js `>= 20` ESM stdio MCP server using built-in `fetch`.

## Build & Verify

```bash
npm run check
npm test
npm run pack
npm run smoke:zip
LARRY_AGENT_REPO=/path/to/LarryAgent npm run verify:archive
```

## Install in Larry Agent

- **Local Dev Link**: Larry Agent → Tools & Plugins → Plugins → Install → Link Local Folder (Dev) → select your local checkout folder.
- **Archive Install**: Run `npm run pack` and install `dist/gcal-0.1.0.zip`.

## Interactive Prototype

Open `demos/gcal-plugin/index.html` directly in any browser to preview the Third Pane UI offline.
