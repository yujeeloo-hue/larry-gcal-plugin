// MCP tool definitions + handlers for the Google Calendar plugin.
// Model-visible `gcal_*` tools give Larry Agent full Calendar access;
// App-only `panel_*` tools power the Google Calendar Third Pane (`ui/pane.html`).

import { CalendarError, EVENT_COLORS } from "./calendarClient.mjs";

const APP_ONLY_META = { ui: { visibility: ["app"] } };

function jsonResult(payload, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    ...(isError ? { isError: true } : {}),
  };
}

function requireAuth(auth) {
  if (!auth.store.isSignedIn()) {
    throw new Error("Not signed in to Google Calendar. Open the Calendar pane to sign in first.");
  }
}

function toError(err) {
  if (err instanceof CalendarError) return err.message;
  return err instanceof Error ? err.message : String(err);
}

export const MODEL_TOOLS = [
  {
    name: "gcal_get_status",
    description: "Get the signed-in Google Calendar account, timezone, calendars count, and preferences (never returns tokens).",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "gcal_list_calendars",
    description: "List all calendars in the user's Google Calendar account with IDs, colors, timezones, and access roles.",
    inputSchema: {
      type: "object",
      properties: {
        showHidden: { type: "boolean", description: "Include hidden calendars (default false)." },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "gcal_list_events",
    description: "List Google Calendar events in a date/time window for one calendar or across all visible calendars.",
    inputSchema: {
      type: "object",
      properties: {
        calendarId: {
          type: "string",
          description: "Specific calendar ID (e.g. 'primary'), or 'all' to query all visible calendars (default 'all').",
        },
        timeMin: {
          type: "string",
          description: "Start of time window in RFC3339/ISO-8601 (defaults to start of today).",
        },
        timeMax: {
          type: "string",
          description: "End of time window in RFC3339/ISO-8601 (defaults to 7 days from timeMin).",
        },
        limit: { type: "number", description: "Max events per calendar (1-250, default 50)." },
        timeZone: { type: "string", description: "Optional IANA timezone override." },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "gcal_search_events",
    description: "Search Google Calendar events by text query across one calendar or all visible calendars.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Free-text search term matching title, description, location, or attendees." },
        calendarId: { type: "string", description: "Calendar ID or 'all' (default 'all')." },
        timeMin: { type: "string", description: "Optional RFC3339 lower bound." },
        timeMax: { type: "string", description: "Optional RFC3339 upper bound." },
        limit: { type: "number", description: "Max results per calendar (1-100, default 30)." },
      },
      required: ["query"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "gcal_get_event",
    description: "Get complete details of a Google Calendar event including attendees, Google Meet link, recurrence, and reminders.",
    inputSchema: {
      type: "object",
      properties: {
        eventId: { type: "string", description: "Google Calendar event ID." },
        calendarId: { type: "string", description: "Calendar ID (default 'primary')." },
      },
      required: ["eventId"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "gcal_create_event",
    description: "Create a new timed or all-day Google Calendar event with optional attendees, location, recurrence, reminders, and Google Meet link.",
    inputSchema: {
      type: "object",
      properties: {
        calendarId: { type: "string", description: "Target calendar ID (default 'primary')." },
        summary: { type: "string", description: "Event title." },
        start: { type: "string", description: "Start RFC3339 dateTime (timed) or YYYY-MM-DD (all-day)." },
        end: { type: "string", description: "End RFC3339 dateTime (timed, defaults to +1h) or YYYY-MM-DD (all-day)." },
        allDay: { type: "boolean", description: "Set true for an all-day event (default false)." },
        timeZone: { type: "string", description: "Optional IANA timezone, e.g. Asia/Shanghai or America/Los_Angeles." },
        description: { type: "string", description: "Event description or agenda notes." },
        location: { type: "string", description: "Physical address or meeting room." },
        attendees: {
          type: "array",
          items: { type: "string" },
          description: "List of attendee email addresses.",
        },
        colorId: {
          type: "string",
          enum: Object.keys(EVENT_COLORS),
          description: "Optional Google Calendar color ID (1-11).",
        },
        recurrence: {
          type: "array",
          items: { type: "string" },
          description: "Optional RFC 5545 recurrence rules, e.g. ['RRULE:FREQ=WEEKLY;COUNT=10'].",
        },
        reminderMinutes: {
          type: "number",
          description: "Popup reminder lead time in minutes before start (-1 for none; omit for calendar default).",
        },
        addMeetLink: { type: "boolean", description: "Attach a new Google Meet video conference link." },
        sendUpdates: {
          type: "string",
          enum: ["none", "all", "externalOnly"],
          description: "Whether to email attendees (default 'none').",
        },
      },
      required: ["summary", "start"],
    },
  },
  {
    name: "gcal_quick_add",
    description: "Create an event using Google Calendar natural-language Quick Add (e.g. 'Design review tomorrow 3pm-4pm').",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Natural language event description." },
        calendarId: { type: "string", description: "Target calendar ID (default 'primary')." },
        sendUpdates: { type: "string", enum: ["none", "all", "externalOnly"], description: "Email updates mode (default 'none')." },
      },
      required: ["text"],
    },
  },
  {
    name: "gcal_update_event",
    description: "Update or reschedule an existing Google Calendar event.",
    inputSchema: {
      type: "object",
      properties: {
        eventId: { type: "string", description: "Event ID to update." },
        calendarId: { type: "string", description: "Calendar ID (default 'primary')." },
        summary: { type: "string", description: "Updated title." },
        start: { type: "string", description: "Updated start RFC3339 dateTime or YYYY-MM-DD." },
        end: { type: "string", description: "Updated end RFC3339 dateTime or YYYY-MM-DD." },
        allDay: { type: "boolean", description: "Whether the updated event is all-day." },
        timeZone: { type: "string", description: "Optional IANA timezone." },
        description: { type: "string", description: "Updated description." },
        location: { type: "string", description: "Updated location." },
        attendees: { type: "array", items: { type: "string" }, description: "Replacement attendee email list." },
        colorId: { type: "string", description: "Updated color ID (1-11) or empty string to reset." },
        recurrence: { type: "array", items: { type: "string" }, description: "Updated RRULE array." },
        reminderMinutes: { type: "number", description: "Popup reminder minutes (-1 for none)." },
        addMeetLink: { type: "boolean", description: "Set true to attach a Google Meet link." },
        sendUpdates: { type: "string", enum: ["none", "all", "externalOnly"], description: "Email updates mode (default 'none')." },
      },
      required: ["eventId"],
    },
  },
  {
    name: "gcal_delete_event",
    description: "Delete a Google Calendar event permanently.",
    inputSchema: {
      type: "object",
      properties: {
        eventId: { type: "string", description: "Event ID to delete." },
        calendarId: { type: "string", description: "Calendar ID (default 'primary')." },
        sendUpdates: { type: "string", enum: ["none", "all", "externalOnly"], description: "Email cancellation notices (default 'none')." },
      },
      required: ["eventId"],
    },
    annotations: { destructiveHint: true },
  },
  {
    name: "gcal_rsvp_event",
    description: "Respond to a Google Calendar event invitation (accept, tentative/maybe, or decline).",
    inputSchema: {
      type: "object",
      properties: {
        eventId: { type: "string", description: "Event ID." },
        calendarId: { type: "string", description: "Calendar ID (default 'primary')." },
        responseStatus: {
          type: "string",
          enum: ["accepted", "tentative", "declined"],
          description: "RSVP response status.",
        },
        sendUpdates: { type: "string", enum: ["none", "all", "externalOnly"], description: "Notify organizer (default 'none')." },
      },
      required: ["eventId", "responseStatus"],
    },
  },
  {
    name: "gcal_move_event",
    description: "Move an event from one Google Calendar to another.",
    inputSchema: {
      type: "object",
      properties: {
        eventId: { type: "string", description: "Event ID." },
        sourceCalendarId: { type: "string", description: "Source calendar ID (default 'primary')." },
        destinationCalendarId: { type: "string", description: "Destination calendar ID." },
        sendUpdates: { type: "string", enum: ["none", "all", "externalOnly"] },
      },
      required: ["eventId", "destinationCalendarId"],
    },
  },
  {
    name: "gcal_free_busy",
    description: "Query busy intervals and compute available free slots across one or more calendars or attendee emails.",
    inputSchema: {
      type: "object",
      properties: {
        timeMin: { type: "string", description: "Window start in RFC3339/ISO-8601." },
        timeMax: { type: "string", description: "Window end in RFC3339/ISO-8601." },
        calendarIds: {
          type: "array",
          items: { type: "string" },
          description: "Calendar IDs or emails to check (defaults to ['primary']).",
        },
        minDurationMinutes: { type: "number", description: "Minimum free slot length in minutes (default 30)." },
        timeZone: { type: "string", description: "Optional IANA timezone." },
      },
      required: ["timeMin", "timeMax"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "gcal_create_calendar",
    description: "Create a new secondary Google Calendar.",
    inputSchema: {
      type: "object",
      properties: {
        summary: { type: "string", description: "Calendar name." },
        description: { type: "string", description: "Optional description." },
        timeZone: { type: "string", description: "Optional IANA timezone." },
      },
      required: ["summary"],
    },
  },
];

export const PANEL_TOOLS = [
  {
    name: "panel_get_state",
    description: "Return Third Pane auth state, calendars, settings, and events for the active date range or search query.",
    inputSchema: {
      type: "object",
      properties: {
        timeMin: { type: "string" },
        timeMax: { type: "string" },
        query: { type: "string" },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_get_event_detail",
    description: "Return full metadata for a single Google Calendar event.",
    inputSchema: {
      type: "object",
      properties: { calendarId: { type: "string" }, eventId: { type: "string" } },
      required: ["eventId"],
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_create_event",
    description: "Create a new event from the Third Pane editor.",
    inputSchema: {
      type: "object",
      properties: {
        calendarId: { type: "string" },
        summary: { type: "string" },
        start: { type: "string" },
        end: { type: "string" },
        allDay: { type: "boolean" },
        endInclusive: { type: "boolean" },
        timeZone: { type: "string" },
        description: { type: "string" },
        location: { type: "string" },
        attendees: { type: "array", items: { type: "string" } },
        colorId: { type: "string" },
        recurrence: { type: "array", items: { type: "string" } },
        reminderMinutes: { type: "number" },
        addMeetLink: { type: "boolean" },
        sendUpdates: { type: "string" },
      },
      required: ["summary", "start"],
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_quick_add",
    description: "Create an event via Google Calendar Quick Add natural-language parsing.",
    inputSchema: {
      type: "object",
      properties: { calendarId: { type: "string" }, text: { type: "string" } },
      required: ["text"],
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_update_event",
    description: "Update an existing event from the Third Pane editor.",
    inputSchema: {
      type: "object",
      properties: {
        calendarId: { type: "string" },
        eventId: { type: "string" },
        summary: { type: "string" },
        start: { type: "string" },
        end: { type: "string" },
        allDay: { type: "boolean" },
        endInclusive: { type: "boolean" },
        timeZone: { type: "string" },
        description: { type: "string" },
        location: { type: "string" },
        attendees: { type: "array", items: { type: "string" } },
        colorId: { type: "string" },
        recurrence: { type: "array", items: { type: "string" } },
        reminderMinutes: { type: "number" },
        addMeetLink: { type: "boolean" },
        sendUpdates: { type: "string" },
      },
      required: ["eventId"],
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_delete_event",
    description: "Delete an event from Google Calendar.",
    inputSchema: {
      type: "object",
      properties: {
        calendarId: { type: "string" },
        eventId: { type: "string" },
        sendUpdates: { type: "string" },
      },
      required: ["eventId"],
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_rsvp_event",
    description: "RSVP to an event invitation (accepted, tentative, declined).",
    inputSchema: {
      type: "object",
      properties: {
        calendarId: { type: "string" },
        eventId: { type: "string" },
        responseStatus: { type: "string" },
        sendUpdates: { type: "string" },
      },
      required: ["eventId", "responseStatus"],
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_move_event",
    description: "Move an event to another calendar.",
    inputSchema: {
      type: "object",
      properties: {
        sourceCalendarId: { type: "string" },
        eventId: { type: "string" },
        destinationCalendarId: { type: "string" },
      },
      required: ["eventId", "destinationCalendarId"],
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_toggle_calendar",
    description: "Show or hide a calendar in the Third Pane.",
    inputSchema: {
      type: "object",
      properties: { calendarId: { type: "string" }, visible: { type: "boolean" } },
      required: ["calendarId", "visible"],
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_create_calendar",
    description: "Create a secondary calendar.",
    inputSchema: {
      type: "object",
      properties: { summary: { type: "string" }, description: { type: "string" }, timeZone: { type: "string" } },
      required: ["summary"],
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_set_preferences",
    description: "Persist week start day (0=Sun, 1=Mon) or default view.",
    inputSchema: {
      type: "object",
      properties: { weekStartsOn: { type: "number" }, defaultView: { type: "string" } },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_get_context_payload",
    description: "Build structured event or schedule text payload to attach to Larry Agent conversation context.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string" }, // "event" | "agenda"
        calendarId: { type: "string" },
        eventId: { type: "string" },
        label: { type: "string" },
        timeMin: { type: "string" },
        timeMax: { type: "string" },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_import_credentials",
    description: "Import a Google Cloud Desktop OAuth credentials.json string.",
    inputSchema: { type: "object", properties: { jsonText: { type: "string" } }, required: ["jsonText"] },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_start_oauth",
    description: "Start Desktop OAuth 2.0 PKCE Loopback login and return the Google authorization URL.",
    inputSchema: {
      type: "object",
      properties: {
        clientId: { type: "string" },
        clientSecret: { type: "string" },
        scopeMode: { type: "string" },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_poll_oauth",
    description: "Poll the status of the pending Desktop OAuth 2.0 Loopback sign-in.",
    inputSchema: { type: "object", properties: {} },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_cancel_oauth",
    description: "Cancel the pending Desktop OAuth 2.0 Loopback listener.",
    inputSchema: { type: "object", properties: {} },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_sign_in_token",
    description: "Sign in directly with a Google OAuth Access Token (validated via userinfo before saving).",
    inputSchema: { type: "object", properties: { token: { type: "string" } }, required: ["token"] },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_switch_account",
    description: "Switch the active signed-in Google account.",
    inputSchema: { type: "object", properties: { email: { type: "string" } }, required: ["email"] },
    _meta: APP_ONLY_META,
  },
  {
    name: "panel_sign_out",
    description: "Sign out the active Google account (or specified email).",
    inputSchema: { type: "object", properties: { email: { type: "string" } } },
    _meta: APP_ONLY_META,
  },
];

export const ALL_TOOLS = [...MODEL_TOOLS, ...PANEL_TOOLS];

function defaultEventWindow() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 7 * 86400_000);
  return { timeMin: start.toISOString(), timeMax: end.toISOString() };
}

export function createToolHandlers({ auth, client, store, panel, logger }) {
  async function resolveCalendarsForQuery(calendarId) {
    if (calendarId && calendarId !== "all") {
      try {
        const meta = await client.getCalendar(calendarId);
        return [meta];
      } catch {
        return [{ id: calendarId, summary: calendarId, backgroundColor: "#039be5", canWrite: true }];
      }
    }
    const all = await client.listCalendars();
    const hidden = new Set(store.getHiddenCalendarIds());
    const visible = all.filter((c) => !hidden.has(c.id) && c.selected !== false);
    return visible.length ? visible : all.slice(0, 1);
  }

  return {
    /* ---------- Model-visible ---------- */

    async gcal_get_status() {
      try {
        const status = auth.getStatus();
        if (!status.signedIn) {
          return jsonResult({
            signedIn: false,
            weekStartsOn: status.weekStartsOn,
            defaultView: status.defaultView,
          });
        }
        const [calendars, settings] = await Promise.all([
          client.listCalendars(),
          client.getSettings(),
        ]);
        const primary = calendars.find((c) => c.primary) || calendars[0] || null;
        return jsonResult({
          signedIn: true,
          account: status.account,
          accounts: status.accounts.map((a) => a.email),
          timeZone: settings.timezone || primary?.timeZone || "",
          primaryCalendar: primary ? { id: primary.id, summary: primary.summary, timeZone: primary.timeZone } : null,
          calendarCount: calendars.length,
          weekStartsOn: status.weekStartsOn,
          defaultView: status.defaultView,
        });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_list_calendars(args = {}) {
      try {
        requireAuth(auth);
        const calendars = await client.listCalendars({ showHidden: Boolean(args.showHidden) });
        const hiddenSet = new Set(store.getHiddenCalendarIds());
        return jsonResult({
          total: calendars.length,
          calendars: calendars.map((c) => ({ ...c, visible: !hiddenSet.has(c.id) && c.selected !== false })),
        });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_list_events(args = {}) {
      try {
        requireAuth(auth);
        const win = defaultEventWindow();
        const timeMin = args.timeMin || win.timeMin;
        const timeMax = args.timeMax || win.timeMax;
        const calendars = await resolveCalendarsForQuery(args.calendarId || "all");
        const res = await client.listEventsAcrossCalendars({
          calendars,
          timeMin,
          timeMax,
          maxResultsPerCalendar: Number(args.limit) || 50,
          timeZone: args.timeZone || "",
        });
        return jsonResult({
          timeMin,
          timeMax,
          total: res.events.length,
          events: res.events,
          ...(res.errors.length ? { warnings: res.errors } : {}),
        });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_search_events(args = {}) {
      try {
        requireAuth(auth);
        const query = String(args.query || "").trim();
        if (!query) throw new CalendarError("Search query is required.", 400);
        const calendars = await resolveCalendarsForQuery(args.calendarId || "all");
        const res = await client.listEventsAcrossCalendars({
          calendars,
          timeMin: args.timeMin || "",
          timeMax: args.timeMax || "",
          q: query,
          maxResultsPerCalendar: Number(args.limit) || 30,
        });
        return jsonResult({
          query,
          total: res.events.length,
          events: res.events,
        });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_get_event(args = {}) {
      try {
        requireAuth(auth);
        const detail = await panel.getEventDetail(args.calendarId || "primary", args.eventId);
        return jsonResult(detail);
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_create_event(args = {}) {
      try {
        requireAuth(auth);
        const event = await client.createEvent(args.calendarId || "primary", {
          summary: args.summary,
          start: args.start,
          end: args.end,
          allDay: Boolean(args.allDay),
          timeZone: args.timeZone || "",
          description: args.description,
          location: args.location,
          attendees: args.attendees,
          colorId: args.colorId,
          recurrence: args.recurrence,
          reminderMinutes: args.reminderMinutes,
          addMeetLink: Boolean(args.addMeetLink),
          sendUpdates: args.sendUpdates || "none",
        });
        return jsonResult({ ok: true, event });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_quick_add(args = {}) {
      try {
        requireAuth(auth);
        const event = await client.quickAddEvent(args.calendarId || "primary", args.text, {
          sendUpdates: args.sendUpdates || "none",
        });
        return jsonResult({ ok: true, event });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_update_event(args = {}) {
      try {
        requireAuth(auth);
        const event = await client.updateEvent(args.calendarId || "primary", args.eventId, {
          summary: args.summary,
          start: args.start,
          end: args.end,
          allDay: args.allDay,
          timeZone: args.timeZone,
          description: args.description,
          location: args.location,
          attendees: args.attendees,
          colorId: args.colorId,
          recurrence: args.recurrence,
          reminderMinutes: args.reminderMinutes,
          addMeetLink: Boolean(args.addMeetLink),
          sendUpdates: args.sendUpdates || "none",
        });
        return jsonResult({ ok: true, event });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_delete_event(args = {}) {
      try {
        requireAuth(auth);
        const res = await client.deleteEvent(args.calendarId || "primary", args.eventId, {
          sendUpdates: args.sendUpdates || "none",
        });
        return jsonResult({ ok: true, ...res });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_rsvp_event(args = {}) {
      try {
        requireAuth(auth);
        const event = await client.rsvpEvent(
          args.calendarId || "primary",
          args.eventId,
          args.responseStatus,
          { sendUpdates: args.sendUpdates || "none" },
        );
        return jsonResult({ ok: true, event });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_move_event(args = {}) {
      try {
        requireAuth(auth);
        const event = await client.moveEvent(
          args.sourceCalendarId || "primary",
          args.eventId,
          args.destinationCalendarId,
          { sendUpdates: args.sendUpdates || "none" },
        );
        return jsonResult({ ok: true, event });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_free_busy(args = {}) {
      try {
        requireAuth(auth);
        const res = await client.queryFreeBusy({
          timeMin: args.timeMin,
          timeMax: args.timeMax,
          calendarIds: args.calendarIds,
          timeZone: args.timeZone || "",
          minDurationMinutes: Number(args.minDurationMinutes) || 30,
        });
        return jsonResult(res);
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async gcal_create_calendar(args = {}) {
      try {
        requireAuth(auth);
        const calendar = await client.createCalendar({
          summary: args.summary,
          description: args.description || "",
          timeZone: args.timeZone || "",
        });
        return jsonResult({ ok: true, calendar });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    /* ---------- App-only Third Pane ---------- */

    async panel_get_state(args = {}) {
      try {
        const state = await panel.getState(args);
        return jsonResult(state);
      } catch (err) {
        logger?.warn?.("panel.get_state_failed", { error: toError(err) });
        return jsonResult({
          mode: "error",
          auth: auth.getStatus(),
          error: toError(err),
          settings: null,
          calendars: [],
          events: [],
        });
      }
    },

    async panel_get_event_detail(args = {}) {
      try {
        requireAuth(auth);
        const detail = await panel.getEventDetail(args.calendarId || "primary", args.eventId);
        return jsonResult(detail);
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_create_event(args = {}) {
      try {
        requireAuth(auth);
        const event = await client.createEvent(args.calendarId || "primary", args);
        return jsonResult({ ok: true, event });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_quick_add(args = {}) {
      try {
        requireAuth(auth);
        const event = await client.quickAddEvent(args.calendarId || "primary", args.text);
        return jsonResult({ ok: true, event });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_update_event(args = {}) {
      try {
        requireAuth(auth);
        const event = await client.updateEvent(args.calendarId || "primary", args.eventId, args);
        return jsonResult({ ok: true, event });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_delete_event(args = {}) {
      try {
        requireAuth(auth);
        const res = await client.deleteEvent(args.calendarId || "primary", args.eventId, {
          sendUpdates: args.sendUpdates || "none",
        });
        return jsonResult({ ok: true, ...res });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_rsvp_event(args = {}) {
      try {
        requireAuth(auth);
        const event = await client.rsvpEvent(
          args.calendarId || "primary",
          args.eventId,
          args.responseStatus,
          { sendUpdates: args.sendUpdates || "none" },
        );
        return jsonResult({ ok: true, event });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_move_event(args = {}) {
      try {
        requireAuth(auth);
        const event = await client.moveEvent(
          args.sourceCalendarId || "primary",
          args.eventId,
          args.destinationCalendarId,
        );
        return jsonResult({ ok: true, event });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_toggle_calendar(args = {}) {
      try {
        requireAuth(auth);
        const hiddenCalendarIds = await store.setCalendarHidden(args.calendarId, !args.visible);
        return jsonResult({ ok: true, hiddenCalendarIds });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_create_calendar(args = {}) {
      try {
        requireAuth(auth);
        const calendar = await client.createCalendar({
          summary: args.summary,
          description: args.description || "",
          timeZone: args.timeZone || "",
        });
        return jsonResult({ ok: true, calendar });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_set_preferences(args = {}) {
      try {
        const prefs = await store.setPreferences({
          weekStartsOn: args.weekStartsOn,
          defaultView: args.defaultView,
        });
        return jsonResult({ ok: true, ...prefs, auth: auth.getStatus() });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_get_context_payload(args = {}) {
      try {
        requireAuth(auth);
        const payload = args.kind === "agenda"
          ? await panel.buildAgendaContextPayload({
              label: args.label || "Schedule",
              timeMin: args.timeMin,
              timeMax: args.timeMax,
            })
          : await panel.buildEventContextPayload(args.calendarId || "primary", args.eventId);
        return jsonResult({ ok: true, ...payload });
      } catch (err) {
        return jsonResult({ error: toError(err) }, true);
      }
    },

    async panel_import_credentials(args = {}) {
      try {
        const authStatus = await auth.importCredentialsJson(args.jsonText);
        return jsonResult({ ok: true, auth: authStatus });
      } catch (err) {
        return jsonResult({ ok: false, error: toError(err) }, true);
      }
    },

    async panel_start_oauth(args = {}) {
      try {
        const pendingOAuth = await auth.startLoopbackOAuth({
          clientId: args.clientId,
          clientSecret: args.clientSecret,
          scopeMode: args.scopeMode,
        });
        return jsonResult({ ok: true, pendingOAuth, auth: auth.getStatus() });
      } catch (err) {
        return jsonResult({ ok: false, error: toError(err) }, true);
      }
    },

    async panel_poll_oauth() {
      const res = auth.pollLoopbackStatus();
      return jsonResult({ ok: true, ...res });
    },

    async panel_cancel_oauth() {
      auth.cancelLoopbackOAuth();
      return jsonResult({ ok: true });
    },

    async panel_sign_in_token(args = {}) {
      try {
        const account = await auth.signInWithAccessToken(args.token);
        return jsonResult({ ok: true, account, auth: auth.getStatus() });
      } catch (err) {
        return jsonResult({ ok: false, error: toError(err) }, true);
      }
    },

    async panel_switch_account(args = {}) {
      try {
        const account = await auth.switchAccount(args.email);
        return jsonResult({ ok: true, account, auth: auth.getStatus() });
      } catch (err) {
        return jsonResult({ ok: false, error: toError(err) }, true);
      }
    },

    async panel_sign_out(args = {}) {
      await auth.signOut(args.email);
      return jsonResult({ ok: true, auth: auth.getStatus() });
    },
  };
}
