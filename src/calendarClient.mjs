// Zero-dependency Google Calendar REST API v3 client using built-in fetch.
// Supports calendarList, events across calendars, search, CRUD, quickAdd, RSVP,
// move between calendars, Google Meet creation, freeBusy + free-slot calculation, and user settings.

import { randomUUID } from "node:crypto";

const API_BASE = "https://www.googleapis.com/calendar/v3";

export const EVENT_COLORS = {
  "1": { id: "1", name: "Lavender", hex: "#7986cb" },
  "2": { id: "2", name: "Sage", hex: "#33b679" },
  "3": { id: "3", name: "Grape", hex: "#8e24aa" },
  "4": { id: "4", name: "Flamingo", hex: "#e67c73" },
  "5": { id: "5", name: "Banana", hex: "#f6bf26" },
  "6": { id: "6", name: "Tangerine", hex: "#f4511e" },
  "7": { id: "7", name: "Peacock", hex: "#039be5" },
  "8": { id: "8", name: "Graphite", hex: "#616161" },
  "9": { id: "9", name: "Blueberry", hex: "#3f51b5" },
  "10": { id: "10", name: "Basil", hex: "#0b8043" },
  "11": { id: "11", name: "Tomato", hex: "#d50000" },
};

export class CalendarError extends Error {
  constructor(message, status = 0, code = "") {
    super(message);
    this.name = "CalendarError";
    this.status = status;
    this.code = code;
  }
}

export function addDaysYmd(ymd, deltaDays) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || "").trim());
  if (!m) return String(ymd || "");
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

export function toDateOnly(val) {
  const s = String(val || "").trim();
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return m ? m[1] : "";
}

export function normalizeCalendar(raw) {
  if (!raw || typeof raw !== "object") return null;
  const accessRole = String(raw.accessRole || "reader");
  return {
    id: String(raw.id || ""),
    summary: String(raw.summaryOverride || raw.summary || raw.id || ""),
    originalSummary: String(raw.summary || ""),
    description: String(raw.description || ""),
    timeZone: String(raw.timeZone || ""),
    colorId: String(raw.colorId || ""),
    backgroundColor: String(raw.backgroundColor || "#039be5"),
    foregroundColor: String(raw.foregroundColor || "#ffffff"),
    primary: Boolean(raw.primary),
    selected: raw.selected !== false,
    hidden: Boolean(raw.hidden),
    accessRole,
    canWrite: accessRole === "owner" || accessRole === "writer",
    defaultReminders: Array.isArray(raw.defaultReminders) ? raw.defaultReminders : [],
  };
}

function extractMeetLink(raw) {
  if (raw.conferenceData?.entryPoints && Array.isArray(raw.conferenceData.entryPoints)) {
    const video = raw.conferenceData.entryPoints.find((e) => e?.entryPointType === "video" && e?.uri);
    if (video) return String(video.uri);
  }
  if (raw.hangoutLink) return String(raw.hangoutLink);
  return "";
}

export function normalizeEvent(raw, calMeta = null) {
  if (!raw || typeof raw !== "object") return null;
  const startObj = raw.start || {};
  const endObj = raw.end || {};
  const allDay = Boolean(startObj.date && !startObj.dateTime);
  const start = String(allDay ? startObj.date : (startObj.dateTime || ""));
  const end = String(allDay ? endObj.date : (endObj.dateTime || ""));
  const displayEndDate = allDay && end ? addDaysYmd(end, -1) : (allDay ? start : "");

  const attendees = Array.isArray(raw.attendees)
    ? raw.attendees.map((a) => ({
        email: String(a?.email || ""),
        displayName: String(a?.displayName || ""),
        responseStatus: String(a?.responseStatus || "needsAction"),
        organizer: Boolean(a?.organizer),
        self: Boolean(a?.self),
        optional: Boolean(a?.optional),
        resource: Boolean(a?.resource),
      }))
    : [];
  const selfAtt = attendees.find((a) => a.self);

  const colorId = raw.colorId ? String(raw.colorId) : "";
  const calColor = calMeta?.backgroundColor || "#039be5";
  const color = (colorId && EVENT_COLORS[colorId]?.hex) || calColor;

  return {
    id: String(raw.id || ""),
    calendarId: String(calMeta?.id || raw._calendarId || "primary"),
    calendarSummary: String(calMeta?.summary || ""),
    calendarColor: calColor,
    canWrite: calMeta ? Boolean(calMeta.canWrite) : true,
    summary: String(raw.summary || ""),
    description: String(raw.description || ""),
    location: String(raw.location || ""),
    status: String(raw.status || "confirmed"),
    eventType: String(raw.eventType || "default"),
    allDay,
    start,
    end,
    displayEndDate,
    timeZone: String(startObj.timeZone || endObj.timeZone || calMeta?.timeZone || ""),
    htmlLink: String(raw.htmlLink || ""),
    meetLink: extractMeetLink(raw),
    conferenceName: String(raw.conferenceData?.conferenceSolution?.name || (raw.hangoutLink ? "Google Meet" : "")),
    colorId,
    color,
    organizer: raw.organizer
      ? {
          email: String(raw.organizer.email || ""),
          displayName: String(raw.organizer.displayName || ""),
          self: Boolean(raw.organizer.self),
        }
      : null,
    creator: raw.creator
      ? {
          email: String(raw.creator.email || ""),
          displayName: String(raw.creator.displayName || ""),
          self: Boolean(raw.creator.self),
        }
      : null,
    attendees,
    selfResponseStatus: selfAtt ? selfAtt.responseStatus : "",
    recurrence: Array.isArray(raw.recurrence) ? raw.recurrence.slice() : [],
    recurringEventId: String(raw.recurringEventId || ""),
    reminders: raw.reminders && typeof raw.reminders === "object"
      ? {
          useDefault: raw.reminders.useDefault !== false,
          overrides: Array.isArray(raw.reminders.overrides) ? raw.reminders.overrides : [],
        }
      : { useDefault: true, overrides: [] },
    visibility: String(raw.visibility || "default"),
    transparency: String(raw.transparency || "opaque"),
    created: String(raw.created || ""),
    updated: String(raw.updated || ""),
    iCalUID: String(raw.iCalUID || ""),
  };
}

function eventSortTimestamp(ev) {
  if (!ev?.start) return 0;
  if (ev.allDay) return Date.parse(`${ev.start}T00:00:00Z`) || 0;
  return Date.parse(ev.start) || 0;
}

export function mergeBusyIntervals(intervals) {
  const parsed = (intervals || [])
    .map((b) => ({ startMs: Date.parse(b.start), endMs: Date.parse(b.end) }))
    .filter((b) => Number.isFinite(b.startMs) && Number.isFinite(b.endMs) && b.endMs > b.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  const merged = [];
  for (const iv of parsed) {
    const prev = merged[merged.length - 1];
    if (prev && iv.startMs <= prev.endMs) {
      prev.endMs = Math.max(prev.endMs, iv.endMs);
    } else {
      merged.push({ ...iv });
    }
  }
  return merged;
}

export function computeFreeSlots({
  timeMin,
  timeMax,
  busy = [],
  minDurationMinutes = 30,
} = {}) {
  const minMs = Date.parse(timeMin);
  const maxMs = Date.parse(timeMax);
  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs) || maxMs <= minMs) return [];

  const minDurMs = Math.max(1, Number(minDurationMinutes) || 30) * 60_000;
  const merged = mergeBusyIntervals(busy);
  const free = [];
  let cursor = minMs;

  for (const block of merged) {
    const bStart = Math.max(minMs, block.startMs);
    const bEnd = Math.min(maxMs, block.endMs);
    if (bEnd <= bStart) continue;
    if (bStart - cursor >= minDurMs) {
      free.push({
        start: new Date(cursor).toISOString(),
        end: new Date(bStart).toISOString(),
        durationMinutes: Math.round((bStart - cursor) / 60_000),
      });
    }
    cursor = Math.max(cursor, bEnd);
  }
  if (maxMs - cursor >= minDurMs) {
    free.push({
      start: new Date(cursor).toISOString(),
      end: new Date(maxMs).toISOString(),
      durationMinutes: Math.round((maxMs - cursor) / 60_000),
    });
  }
  return free;
}

function normalizeDateTime(input) {
  const s = String(input || "").trim();
  if (!s) return "";
  // Already has timezone designator (Z or +HH:MM / -HH:MM)
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(s)) return s;
  const parsed = new Date(s);
  if (!Number.isFinite(parsed.getTime())) return s;
  return parsed.toISOString();
}

function buildStartEndFields({ allDay, start, end, timeZone, endInclusive = false }) {
  if (allDay) {
    const startDate = toDateOnly(start);
    if (!startDate) throw new CalendarError("Valid start date (YYYY-MM-DD) is required for all-day event.", 400);
    let endDate = toDateOnly(end);
    if (!endDate) {
      endDate = addDaysYmd(startDate, 1);
    } else if (endInclusive || endDate <= startDate) {
      endDate = addDaysYmd(endDate, 1);
    }
    return {
      start: { date: startDate },
      end: { date: endDate },
    };
  }

  const startDt = normalizeDateTime(start);
  if (!startDt) throw new CalendarError("Event start dateTime is required.", 400);
  let endDt = normalizeDateTime(end);
  if (!endDt) {
    const startMs = Date.parse(startDt);
    endDt = Number.isFinite(startMs) ? new Date(startMs + 60 * 60_000).toISOString() : startDt;
  }
  return {
    start: { dateTime: startDt, ...(timeZone ? { timeZone } : {}) },
    end: { dateTime: endDt, ...(timeZone ? { timeZone } : {}) },
  };
}

function normalizeAttendeesInput(attendees) {
  if (!Array.isArray(attendees)) return undefined;
  return attendees
    .map((a) => {
      if (typeof a === "string") {
        const email = a.trim();
        return email ? { email } : null;
      }
      if (a && typeof a === "object" && a.email) {
        return {
          email: String(a.email).trim(),
          ...(a.displayName ? { displayName: String(a.displayName) } : {}),
          ...(a.optional != null ? { optional: Boolean(a.optional) } : {}),
          ...(a.responseStatus ? { responseStatus: String(a.responseStatus) } : {}),
        };
      }
      return null;
    })
    .filter(Boolean);
}

export class GoogleCalendarClient {
  constructor({ auth, fetchImpl = globalThis.fetch, logger = null }) {
    this.auth = auth;
    this.fetchImpl = fetchImpl;
    this.logger = logger;
  }

  async _fetchAuth(url, init = {}, retryAuth = true) {
    const token = await this.auth.getValidAccessToken();
    const headers = new Headers(init.headers || {});
    headers.set("authorization", `Bearer ${token}`);
    const res = await this.fetchImpl(url, { ...init, headers });
    if (res.status === 401 && retryAuth) {
      const refreshed = await this.auth.getValidAccessToken({ forceRefresh: true }).catch(() => null);
      if (refreshed) {
        headers.set("authorization", `Bearer ${refreshed}`);
        return this.fetchImpl(url, { ...init, headers });
      }
    }
    return res;
  }

  async _json(url, init = {}) {
    const res = await this._fetchAuth(url, init);
    if (res.status === 204) return null;
    const text = await res.text();
    let json = null;
    if (text) {
      try { json = JSON.parse(text); } catch { json = null; }
    }
    if (!res.ok) {
      const errMsg = json?.error?.message || text.slice(0, 240) || `Google Calendar API error (HTTP ${res.status})`;
      const code = json?.error?.errors?.[0]?.reason || String(res.status);
      throw new CalendarError(errMsg, res.status, code);
    }
    return json;
  }

  /* ---------- Settings & Calendar List ---------- */

  async getSettings() {
    try {
      const json = await this._json(`${API_BASE}/users/me/settings`);
      const map = {};
      for (const item of json?.items || []) {
        if (item?.id) map[item.id] = item.value;
      }
      return {
        timezone: String(map.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"),
        weekStart: map.weekStart != null ? Number(map.weekStart) : null,
        format24HourTime: map.format24HourTime === "true",
        locale: String(map.locale || ""),
      };
    } catch {
      return {
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        weekStart: null,
        format24HourTime: true,
        locale: "",
      };
    }
  }

  async listCalendars({ showHidden = false, showDeleted = false } = {}) {
    const params = new URLSearchParams({
      maxResults: "250",
      showHidden: showHidden ? "true" : "false",
      showDeleted: showDeleted ? "true" : "false",
    });
    const json = await this._json(`${API_BASE}/users/me/calendarList?${params}`);
    const items = (json?.items || []).map(normalizeCalendar).filter(Boolean);
    items.sort((a, b) => {
      if (a.primary !== b.primary) return a.primary ? -1 : 1;
      if (a.canWrite !== b.canWrite) return a.canWrite ? -1 : 1;
      return a.summary.localeCompare(b.summary);
    });
    return items;
  }

  async getCalendar(calendarId = "primary") {
    const json = await this._json(`${API_BASE}/users/me/calendarList/${encodeURIComponent(calendarId)}`);
    return normalizeCalendar(json);
  }

  async createCalendar({ summary, description = "", timeZone = "", location = "" }) {
    const clean = String(summary || "").trim();
    if (!clean) throw new CalendarError("Calendar summary/name is required.", 400);
    const body = {
      summary: clean,
      ...(description ? { description: String(description) } : {}),
      ...(timeZone ? { timeZone: String(timeZone) } : {}),
      ...(location ? { location: String(location) } : {}),
    };
    const json = await this._json(`${API_BASE}/calendars`, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });
    try {
      return await this.getCalendar(json.id);
    } catch {
      return normalizeCalendar({ ...json, accessRole: "owner" });
    }
  }

  async deleteCalendar(calendarId) {
    const id = String(calendarId || "").trim();
    if (!id || id === "primary") {
      throw new CalendarError("Cannot delete the primary calendar.", 400);
    }
    await this._json(`${API_BASE}/calendars/${encodeURIComponent(id)}`, { method: "DELETE" });
    return { deleted: true, calendarId: id };
  }

  /* ---------- Events Listing & Search ---------- */

  async listEvents({
    calendarId = "primary",
    calendarMeta = null,
    timeMin = "",
    timeMax = "",
    q = "",
    singleEvents = true,
    orderBy = "startTime",
    maxResults = 250,
    pageToken = "",
    showDeleted = false,
    timeZone = "",
  } = {}) {
    const params = new URLSearchParams({
      maxResults: String(Math.min(2500, Math.max(1, Number(maxResults) || 250))),
      singleEvents: singleEvents ? "true" : "false",
      showDeleted: showDeleted ? "true" : "false",
    });
    if (singleEvents) {
      params.set("orderBy", orderBy === "updated" ? "updated" : "startTime");
    } else if (orderBy === "updated") {
      params.set("orderBy", "updated");
    }
    if (timeMin) params.set("timeMin", normalizeDateTime(timeMin));
    if (timeMax) params.set("timeMax", normalizeDateTime(timeMax));
    if (q && String(q).trim()) params.set("q", String(q).trim());
    if (pageToken) params.set("pageToken", String(pageToken));
    if (timeZone) params.set("timeZone", String(timeZone));

    const json = await this._json(
      `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
    );
    const meta = calendarMeta || { id: calendarId, summary: json?.summary || calendarId, timeZone: json?.timeZone || "" };
    const events = (json?.items || [])
      .filter((ev) => showDeleted || ev?.status !== "cancelled")
      .map((ev) => normalizeEvent(ev, meta))
      .filter(Boolean);

    return {
      events,
      nextPageToken: String(json?.nextPageToken || ""),
      timeZone: String(json?.timeZone || meta.timeZone || ""),
      summary: String(json?.summary || meta.summary || ""),
    };
  }

  async listEventsAcrossCalendars({
    calendars = [],
    timeMin = "",
    timeMax = "",
    q = "",
    maxResultsPerCalendar = 150,
    timeZone = "",
  } = {}) {
    const targets = calendars.length
      ? calendars
      : [{ id: "primary", summary: "Primary", backgroundColor: "#039be5", canWrite: true }];

    const settled = await Promise.allSettled(
      targets.map((cal) =>
        this.listEvents({
          calendarId: cal.id,
          calendarMeta: cal,
          timeMin,
          timeMax,
          q,
          singleEvents: true,
          orderBy: "startTime",
          maxResults: maxResultsPerCalendar,
          timeZone,
        }),
      ),
    );

    const events = [];
    const errors = [];
    for (let i = 0; i < settled.length; i++) {
      const r = settled[i];
      if (r.status === "fulfilled") {
        events.push(...r.value.events);
      } else {
        errors.push({ calendarId: targets[i].id, error: r.reason?.message || String(r.reason) });
      }
    }

    if (events.length === 0 && errors.length === targets.length && errors.length > 0) {
      throw new CalendarError(errors[0].error, 500);
    }

    events.sort((a, b) => {
      const diff = eventSortTimestamp(a) - eventSortTimestamp(b);
      if (diff !== 0) return diff;
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return a.summary.localeCompare(b.summary);
    });

    return { events, errors };
  }

  async getEvent(calendarId = "primary", eventId, calendarMeta = null) {
    if (!eventId) throw new CalendarError("Event ID is required.", 400);
    const json = await this._json(
      `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    );
    return normalizeEvent(json, calendarMeta || { id: calendarId });
  }

  /* ---------- Mutations ---------- */

  async createEvent(calendarId = "primary", input = {}) {
    const summary = String(input.summary || "").trim();
    if (!summary) throw new CalendarError("Event title (summary) is required.", 400);

    const timeFields = buildStartEndFields({
      allDay: Boolean(input.allDay),
      start: input.start,
      end: input.end,
      timeZone: input.timeZone || "",
      endInclusive: Boolean(input.endInclusive),
    });

    const body = {
      summary,
      ...timeFields,
      ...(input.description != null ? { description: String(input.description) } : {}),
      ...(input.location != null ? { location: String(input.location) } : {}),
      ...(input.colorId && EVENT_COLORS[String(input.colorId)] ? { colorId: String(input.colorId) } : {}),
      ...(input.visibility ? { visibility: String(input.visibility) } : {}),
      ...(input.transparency ? { transparency: String(input.transparency) } : {}),
    };

    const attendees = normalizeAttendeesInput(input.attendees);
    if (attendees && attendees.length) body.attendees = attendees;

    if (Array.isArray(input.recurrence) && input.recurrence.length) {
      body.recurrence = input.recurrence.map((r) => String(r).trim()).filter(Boolean);
    }

    if (input.reminders && typeof input.reminders === "object") {
      body.reminders = input.reminders;
    } else if (typeof input.reminderMinutes === "number" && Number.isFinite(input.reminderMinutes)) {
      body.reminders = input.reminderMinutes < 0
        ? { useDefault: false, overrides: [] }
        : { useDefault: false, overrides: [{ method: "popup", minutes: Math.max(0, Math.round(input.reminderMinutes)) }] };
    }

    const params = new URLSearchParams();
    if (input.sendUpdates === "all" || input.sendUpdates === "externalOnly" || input.sendUpdates === "none") {
      params.set("sendUpdates", input.sendUpdates);
    }
    if (input.addMeetLink) {
      params.set("conferenceDataVersion", "1");
      body.conferenceData = {
        createRequest: {
          requestId: randomUUID(),
          conferenceSolutionKey: { type: "hangoutsMeet" },
        },
      };
    }

    const qs = params.toString() ? `?${params.toString()}` : "";
    const json = await this._json(`${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events${qs}`, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });
    return normalizeEvent(json, { id: calendarId });
  }

  async quickAddEvent(calendarId = "primary", text, { sendUpdates = "none" } = {}) {
    const clean = String(text || "").trim();
    if (!clean) throw new CalendarError("Quick add text is required.", 400);
    const params = new URLSearchParams({ text: clean });
    if (sendUpdates === "all" || sendUpdates === "externalOnly" || sendUpdates === "none") {
      params.set("sendUpdates", sendUpdates);
    }
    const json = await this._json(
      `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/quickAdd?${params}`,
      { method: "POST" },
    );
    return normalizeEvent(json, { id: calendarId });
  }

  async updateEvent(calendarId = "primary", eventId, patch = {}) {
    if (!eventId) throw new CalendarError("Event ID is required.", 400);
    const body = {};

    if (patch.summary !== undefined) body.summary = String(patch.summary).trim();
    if (patch.description !== undefined) body.description = String(patch.description);
    if (patch.location !== undefined) body.location = String(patch.location);
    if (patch.colorId !== undefined) {
      body.colorId = patch.colorId && EVENT_COLORS[String(patch.colorId)] ? String(patch.colorId) : null;
    }
    if (patch.visibility !== undefined) body.visibility = String(patch.visibility);
    if (patch.transparency !== undefined) body.transparency = String(patch.transparency);

    if (patch.start !== undefined || patch.end !== undefined) {
      const timeFields = buildStartEndFields({
        allDay: Boolean(patch.allDay),
        start: patch.start,
        end: patch.end,
        timeZone: patch.timeZone || "",
        endInclusive: Boolean(patch.endInclusive),
      });
      body.start = timeFields.start;
      body.end = timeFields.end;
    }

    if (patch.attendees !== undefined) {
      body.attendees = normalizeAttendeesInput(patch.attendees) || [];
    }

    if (patch.recurrence !== undefined) {
      body.recurrence = Array.isArray(patch.recurrence)
        ? patch.recurrence.map((r) => String(r).trim()).filter(Boolean)
        : [];
    }

    if (patch.reminders && typeof patch.reminders === "object") {
      body.reminders = patch.reminders;
    } else if (typeof patch.reminderMinutes === "number" && Number.isFinite(patch.reminderMinutes)) {
      body.reminders = patch.reminderMinutes < 0
        ? { useDefault: false, overrides: [] }
        : { useDefault: false, overrides: [{ method: "popup", minutes: Math.max(0, Math.round(patch.reminderMinutes)) }] };
    }

    const params = new URLSearchParams();
    if (patch.sendUpdates === "all" || patch.sendUpdates === "externalOnly" || patch.sendUpdates === "none") {
      params.set("sendUpdates", patch.sendUpdates);
    }
    if (patch.addMeetLink) {
      params.set("conferenceDataVersion", "1");
      body.conferenceData = {
        createRequest: {
          requestId: randomUUID(),
          conferenceSolutionKey: { type: "hangoutsMeet" },
        },
      };
    }

    const qs = params.toString() ? `?${params.toString()}` : "";
    const json = await this._json(
      `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}${qs}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify(body),
      },
    );
    return normalizeEvent(json, { id: calendarId });
  }

  async deleteEvent(calendarId = "primary", eventId, { sendUpdates = "none" } = {}) {
    if (!eventId) throw new CalendarError("Event ID is required.", 400);
    const params = new URLSearchParams();
    if (sendUpdates === "all" || sendUpdates === "externalOnly" || sendUpdates === "none") {
      params.set("sendUpdates", sendUpdates);
    }
    const qs = params.toString() ? `?${params.toString()}` : "";
    await this._json(
      `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}${qs}`,
      { method: "DELETE" },
    );
    return { deleted: true, calendarId, eventId };
  }

  async rsvpEvent(calendarId = "primary", eventId, responseStatus, { sendUpdates = "none" } = {}) {
    const valid = new Set(["accepted", "tentative", "declined"]);
    if (!valid.has(responseStatus)) {
      throw new CalendarError("responseStatus must be accepted, tentative, or declined.", 400);
    }
    const raw = await this._json(
      `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    );
    const activeEmail = String(this.auth.store.getActiveAccount()?.email || "").toLowerCase();
    const attendees = Array.isArray(raw?.attendees) ? raw.attendees.map((a) => ({ ...a })) : [];
    let target = attendees.find((a) => a.self);
    if (!target && activeEmail) {
      target = attendees.find((a) => String(a.email || "").toLowerCase() === activeEmail);
    }
    if (target) {
      target.responseStatus = responseStatus;
    } else if (activeEmail) {
      attendees.push({ email: activeEmail, responseStatus });
    } else {
      throw new CalendarError("Unable to identify attendee record for RSVP.", 400);
    }

    const params = new URLSearchParams();
    if (sendUpdates === "all" || sendUpdates === "externalOnly" || sendUpdates === "none") {
      params.set("sendUpdates", sendUpdates);
    }
    const qs = params.toString() ? `?${params.toString()}` : "";
    const updated = await this._json(
      `${API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}${qs}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ attendees }),
      },
    );
    return normalizeEvent(updated, { id: calendarId });
  }

  async moveEvent(sourceCalendarId = "primary", eventId, destinationCalendarId, { sendUpdates = "none" } = {}) {
    if (!eventId) throw new CalendarError("Event ID is required.", 400);
    if (!destinationCalendarId) throw new CalendarError("Destination calendar ID is required.", 400);
    const params = new URLSearchParams({ destination: String(destinationCalendarId) });
    if (sendUpdates === "all" || sendUpdates === "externalOnly" || sendUpdates === "none") {
      params.set("sendUpdates", sendUpdates);
    }
    const json = await this._json(
      `${API_BASE}/calendars/${encodeURIComponent(sourceCalendarId)}/events/${encodeURIComponent(eventId)}/move?${params}`,
      { method: "POST" },
    );
    return normalizeEvent(json, { id: destinationCalendarId });
  }

  /* ---------- Free/Busy ---------- */

  async queryFreeBusy({
    timeMin,
    timeMax,
    calendarIds = ["primary"],
    timeZone = "",
    minDurationMinutes = 30,
  } = {}) {
    const startIso = normalizeDateTime(timeMin);
    const endIso = normalizeDateTime(timeMax);
    if (!startIso || !endIso) {
      throw new CalendarError("timeMin and timeMax are required for free/busy queries.", 400);
    }
    const ids = Array.isArray(calendarIds) && calendarIds.length ? calendarIds : ["primary"];
    const body = {
      timeMin: startIso,
      timeMax: endIso,
      ...(timeZone ? { timeZone } : {}),
      items: ids.map((id) => ({ id: String(id) })),
    };

    const json = await this._json(`${API_BASE}/freeBusy`, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });

    const calendars = {};
    const allBusy = [];
    for (const [calId, data] of Object.entries(json?.calendars || {})) {
      const busy = Array.isArray(data?.busy) ? data.busy : [];
      calendars[calId] = { busy, errors: Array.isArray(data?.errors) ? data.errors : [] };
      allBusy.push(...busy);
    }

    const mergedBusy = mergeBusyIntervals(allBusy).map((b) => ({
      start: new Date(b.startMs).toISOString(),
      end: new Date(b.endMs).toISOString(),
    }));
    const freeSlots = computeFreeSlots({
      timeMin: startIso,
      timeMax: endIso,
      busy: mergedBusy,
      minDurationMinutes,
    });

    return {
      timeMin: startIso,
      timeMax: endIso,
      calendars,
      mergedBusy,
      freeSlots,
    };
  }
}
