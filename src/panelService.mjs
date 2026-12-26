// Coordinates Third Pane state, multi-calendar event loading, details, and context attachment payloads.

function defaultWindow() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  start.setDate(start.getDate() - 7);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 7, 23, 59, 59);
  return { timeMin: start.toISOString(), timeMax: end.toISOString() };
}

function formatEventContext(ev) {
  const lines = [
    `Google Calendar Event: ${ev.summary || "(No title)"}`,
    `Event ID: ${ev.id}`,
    `Calendar: ${ev.calendarSummary || ev.calendarId} (${ev.calendarId})`,
    ev.allDay
      ? `When: ${ev.start}${ev.displayEndDate && ev.displayEndDate !== ev.start ? ` to ${ev.displayEndDate}` : ""} (All day)`
      : `When: ${ev.start} -> ${ev.end}${ev.timeZone ? ` (${ev.timeZone})` : ""}`,
    ev.location ? `Location: ${ev.location}` : null,
    ev.meetLink ? `Google Meet: ${ev.meetLink}` : null,
    ev.organizer?.email ? `Organizer: ${ev.organizer.displayName || ev.organizer.email} <${ev.organizer.email}>` : null,
    ev.selfResponseStatus ? `My RSVP: ${ev.selfResponseStatus}` : null,
    ev.recurrence?.length ? `Recurrence: ${ev.recurrence.join("; ")}` : null,
    ev.htmlLink ? `URL: ${ev.htmlLink}` : null,
  ].filter(Boolean);

  if (ev.attendees?.length) {
    lines.push("Attendees:");
    for (const a of ev.attendees.slice(0, 30)) {
      const label = a.displayName ? `${a.displayName} <${a.email}>` : a.email;
      lines.push(`  - ${label} [${a.responseStatus}${a.optional ? ", optional" : ""}]`);
    }
  }
  if (ev.description) {
    lines.push("", "---", ev.description.slice(0, 8000));
  }
  return lines.join("\n");
}

export class PanelService {
  constructor({ auth, client, store, logger = null }) {
    this.auth = auth;
    this.client = client;
    this.store = store;
    this.logger = logger;
  }

  async getState({
    timeMin = "",
    timeMax = "",
    query = "",
  } = {}) {
    const authStatus = this.auth.getStatus();
    if (!authStatus.signedIn) {
      return {
        mode: "signed_out",
        auth: authStatus,
        settings: null,
        calendars: [],
        events: [],
        timeMin: "",
        timeMax: "",
      };
    }

    const [calRes, setRes] = await Promise.allSettled([
      this.client.listCalendars(),
      this.client.getSettings(),
    ]);

    if (calRes.status === "rejected") {
      throw calRes.reason;
    }

    const hiddenSet = new Set(this.store.getHiddenCalendarIds());
    const calendars = calRes.value.map((cal) => ({
      ...cal,
      visible: !hiddenSet.has(cal.id) && cal.selected !== false,
    }));
    // If user hid nothing explicitly, honor Google's `selected` flag; if explicitly toggled in store, store wins.
    for (const cal of calendars) {
      if (hiddenSet.has(cal.id)) cal.visible = false;
    }

    const settings = setRes.status === "fulfilled"
      ? setRes.value
      : { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", weekStart: null, format24HourTime: true };

    const qTrim = String(query || "").trim();
    const fallbackWin = defaultWindow();
    const effectiveMin = qTrim ? (timeMin || "") : (timeMin || fallbackWin.timeMin);
    const effectiveMax = qTrim ? (timeMax || "") : (timeMax || fallbackWin.timeMax);

    const visibleCals = calendars.filter((c) => c.visible);
    let events = [];
    if (visibleCals.length > 0) {
      const evRes = await this.client.listEventsAcrossCalendars({
        calendars: visibleCals,
        timeMin: effectiveMin,
        timeMax: effectiveMax,
        q: qTrim,
        maxResultsPerCalendar: qTrim ? 50 : 200,
      });
      events = evRes.events;
    }

    return {
      mode: "signed_in",
      auth: this.auth.getStatus(),
      settings,
      calendars,
      events,
      timeMin: effectiveMin,
      timeMax: effectiveMax,
    };
  }

  async getEventDetail(calendarId, eventId) {
    let calMeta = null;
    try {
      calMeta = await this.client.getCalendar(calendarId || "primary");
    } catch {
      calMeta = { id: calendarId || "primary" };
    }
    const event = await this.client.getEvent(calendarId || "primary", eventId, calMeta);
    return { event, calendar: calMeta };
  }

  async buildEventContextPayload(calendarId, eventId) {
    const { event } = await this.getEventDetail(calendarId, eventId);
    return {
      id: `${event.calendarId}:${event.id}`,
      label: event.summary || "(No title)",
      text: formatEventContext(event),
    };
  }

  async buildAgendaContextPayload({ label = "Schedule", timeMin, timeMax } = {}) {
    const state = await this.getState({ timeMin, timeMax });
    const events = state.events || [];
    const header = [
      `Google Calendar Schedule: ${label}`,
      `Range: ${state.timeMin || "—"} -> ${state.timeMax || "—"}`,
      `Timezone: ${state.settings?.timezone || "local"}`,
      `Events (${events.length}):`,
    ];
    const body = events.length
      ? events.map((ev) => {
          const when = ev.allDay ? `[All day ${ev.start}]` : `[${ev.start} – ${ev.end}]`;
          const extra = [
            ev.calendarSummary ? `(${ev.calendarSummary})` : "",
            ev.location ? `@ ${ev.location}` : "",
            ev.meetLink ? `Meet: ${ev.meetLink}` : "",
            ev.selfResponseStatus ? `RSVP: ${ev.selfResponseStatus}` : "",
          ].filter(Boolean).join(" ");
          return `- ${when} ${ev.summary || "(No title)"}${extra ? " " + extra : ""}`;
        })
      : ["- (No events in this range)"];

    return {
      id: `agenda:${timeMin || "range"}:${timeMax || ""}`,
      label,
      text: [...header, "", ...body].join("\n"),
    };
  }
}
