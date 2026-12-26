// Unit tests for AuthStore, GoogleAuthManager (PKCE Loopback, credentials import, token refresh),
// and GoogleCalendarClient (calendars, events, CRUD, Meet link, all-day dates, RSVP, free/busy slots).

import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { GoogleAuthManager, parseGoogleCredentialsJson } from "../src/auth.mjs";
import { computeFreeSlots, GoogleCalendarClient } from "../src/calendarClient.mjs";
import { AuthStore } from "../src/store.mjs";

async function makeTempDir(prefix = "gcal-test-") {
  return fsp.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe("parseGoogleCredentialsJson", () => {
  it("parses standard installed Desktop credentials JSON", () => {
    const parsed = parseGoogleCredentialsJson(JSON.stringify({
      installed: {
        client_id: "123456.apps.googleusercontent.com",
        client_secret: "test-secret-value",
      },
    }));
    assert.equal(parsed.clientId, "123456.apps.googleusercontent.com");
    assert.equal(parsed.clientSecret, "test-secret-value");
  });

  it("rejects empty or invalid JSON", () => {
    assert.throws(() => parseGoogleCredentialsJson(""));
    assert.throws(() => parseGoogleCredentialsJson("{bad"));
    assert.throws(() => parseGoogleCredentialsJson(JSON.stringify({ installed: {} })));
  });
});

describe("AuthStore & GoogleAuthManager", () => {
  it("persists accounts, hidden calendars, and preferences atomically without leaking tokens", async () => {
    const dir = await makeTempDir();
    try {
      const store = await new AuthStore(dir).init();
      await store.upsertAccount({
        email: "alice@example.com",
        name: "Alice",
        accessToken: "secret-access-token",
        refreshToken: "secret-refresh-token",
        expiresAt: Date.now() + 3600_000,
        scopes: ["https://www.googleapis.com/auth/calendar"],
      });
      await store.setCalendarHidden("holidays@group.calendar.google.com", true);
      await store.setPreferences({ weekStartsOn: 0, defaultView: "month" });

      const pub = store.toPublic();
      assert.equal(pub.signedIn, true);
      assert.equal(pub.account.email, "alice@example.com");
      assert.equal(pub.weekStartsOn, 0);
      assert.equal(pub.defaultView, "month");
      assert.deepEqual(pub.hiddenCalendarIds, ["holidays@group.calendar.google.com"]);
      assert.equal(JSON.stringify(pub).includes("secret-access-token"), false);
      assert.equal(JSON.stringify(pub).includes("secret-refresh-token"), false);

      const reloaded = await new AuthStore(dir).init();
      assert.equal(reloaded.isSignedIn(), true);
      assert.equal(reloaded.getAccessToken(), "secret-access-token");
      assert.deepEqual(reloaded.getHiddenCalendarIds(), ["holidays@group.calendar.google.com"]);
      assert.equal(reloaded.data.weekStartsOn, 0);
      assert.equal(reloaded.data.defaultView, "month");
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it("completes Desktop OAuth 2.0 PKCE Loopback callback end-to-end", async () => {
    const dir = await makeTempDir();
    const calls = [];
    const mockFetch = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method || "GET", body: init.body });
      if (String(url).includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({
          access_token: "tok_access_123",
          refresh_token: "tok_refresh_456",
          expires_in: 3600,
          scope: "https://www.googleapis.com/auth/calendar email",
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (String(url).includes("oauth2/v2/userinfo")) {
        return new Response(JSON.stringify({
          email: "demo@example.com",
          name: "Demo User",
          picture: "https://lh3.googleusercontent.com/a/demo",
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("not found", { status: 404 });
    };

    const store = await new AuthStore(dir).init();
    const auth = new GoogleAuthManager({ store, fetchImpl: mockFetch, env: {} });
    try {
      const pending = await auth.startLoopbackOAuth({
        clientId: "test-client.apps.googleusercontent.com",
        clientSecret: "test-secret",
        scopeMode: "calendar",
      });
      assert.equal(pending.status, "waiting");
      assert.match(pending.authUrl, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
      const parsedAuth = new URL(pending.authUrl);
      assert.equal(parsedAuth.searchParams.get("code_challenge_method"), "S256");
      assert.ok(parsedAuth.searchParams.get("scope").includes("https://www.googleapis.com/auth/calendar"));
      const stateParam = parsedAuth.searchParams.get("state");

      const cbRes = await fetch(`${pending.redirectUri}?code=authcode_xyz&state=${encodeURIComponent(stateParam)}`);
      assert.equal(cbRes.status, 200);

      const polled = auth.pollLoopbackStatus();
      assert.equal(polled.status, "completed");
      assert.equal(polled.account.email, "demo@example.com");
      assert.equal(store.isSignedIn(), true);
      assert.equal(store.data.oauthClientId, "test-client.apps.googleusercontent.com");
      assert.equal(calls.some((c) => c.url.includes("oauth2.googleapis.com/token") && String(c.body).includes("code_verifier=")), true);
    } finally {
      auth.dispose();
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it("refreshes expiring access token automatically", async () => {
    const dir = await makeTempDir();
    const mockFetch = async (url) => {
      if (String(url).includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({
          access_token: "fresh_token_999",
          expires_in: 3600,
        }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };
    const store = await new AuthStore(dir).init();
    await store.setOAuthClient({ clientId: "cid-1", clientSecret: "csec-1" });
    await store.upsertAccount({
      email: "user@example.com",
      accessToken: "stale_token",
      refreshToken: "refresh_tok",
      expiresAt: Date.now() - 1000,
    });
    const auth = new GoogleAuthManager({ store, fetchImpl: mockFetch, env: {} });
    try {
      const tok = await auth.getValidAccessToken();
      assert.equal(tok, "fresh_token_999");
      assert.equal(store.getAccessToken(), "fresh_token_999");
    } finally {
      auth.dispose();
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("GoogleCalendarClient", () => {
  it("lists calendars and events, creates Meet & all-day events, RSVPs, and computes free/busy slots", async () => {
    const dir = await makeTempDir();
    const requests = [];
    const mockFetch = async (url, init = {}) => {
      const u = String(url);
      const method = init.method || "GET";
      requests.push({ url: u, method, body: init.body ? JSON.parse(init.body) : null });

      if (u.includes("/users/me/calendarList?")) {
        return new Response(JSON.stringify({
          items: [
            { id: "dev@example.com", summary: "Dev", primary: true, accessRole: "owner", backgroundColor: "#039be5", timeZone: "Asia/Shanghai" },
            { id: "team@group.calendar.google.com", summary: "Team", primary: false, accessRole: "writer", backgroundColor: "#33b679" },
          ],
        }), { status: 200 });
      }
      if (u.includes("/calendars/") && u.includes("/events?") && method === "GET") {
        return new Response(JSON.stringify({
          summary: "Dev",
          timeZone: "Asia/Shanghai",
          items: [
            {
              id: "ev1",
              summary: "Design Sync",
              start: { dateTime: "2026-12-26T10:00:00+08:00" },
              end: { dateTime: "2026-12-26T11:00:00+08:00" },
              conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://meet.google.com/aaa-bbbb-ccc" }] },
              attendees: [{ email: "dev@example.com", self: true, responseStatus: "needsAction" }],
            },
            {
              id: "ev2",
              summary: "Company Offsite",
              start: { date: "2026-12-27" },
              end: { date: "2026-12-29" },
            },
          ],
        }), { status: 200 });
      }
      if (u.includes("/calendars/primary/events") && method === "POST") {
        const body = JSON.parse(init.body);
        return new Response(JSON.stringify({
          id: "ev_new",
          ...body,
          hangoutLink: u.includes("conferenceDataVersion=1") ? "https://meet.google.com/new-meet-123" : undefined,
        }), { status: 200 });
      }
      if (u.includes("/calendars/primary/events/ev1") && method === "GET") {
        return new Response(JSON.stringify({
          id: "ev1",
          summary: "Design Sync",
          start: { dateTime: "2026-12-26T10:00:00+08:00" },
          end: { dateTime: "2026-12-26T11:00:00+08:00" },
          attendees: [
            { email: "boss@example.com", organizer: true, responseStatus: "accepted" },
            { email: "dev@example.com", self: true, responseStatus: "needsAction" },
          ],
        }), { status: 200 });
      }
      if (u.includes("/calendars/primary/events/ev1") && method === "PATCH") {
        const body = JSON.parse(init.body);
        return new Response(JSON.stringify({
          id: "ev1",
          summary: "Design Sync",
          start: { dateTime: "2026-12-26T10:00:00+08:00" },
          end: { dateTime: "2026-12-26T11:00:00+08:00" },
          attendees: body.attendees,
        }), { status: 200 });
      }
      if (u.endsWith("/freeBusy") && method === "POST") {
        return new Response(JSON.stringify({
          calendars: {
            primary: {
              busy: [
                { start: "2026-12-26T10:00:00Z", end: "2026-12-26T11:00:00Z" },
                { start: "2026-12-26T10:30:00Z", end: "2026-12-26T12:00:00Z" },
              ],
            },
          },
        }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };

    const store = await new AuthStore(dir).init();
    await store.upsertAccount({ email: "dev@example.com", accessToken: "tok_live", expiresAt: Date.now() + 3600_000 });
    const auth = new GoogleAuthManager({ store, fetchImpl: mockFetch, env: {} });
    const client = new GoogleCalendarClient({ auth, fetchImpl: mockFetch });

    try {
      const cals = await client.listCalendars();
      assert.equal(cals.length, 2);
      assert.equal(cals[0].primary, true);

      const evRes = await client.listEvents({ calendarId: cals[0].id, calendarMeta: cals[0] });
      assert.equal(evRes.events.length, 2);
      assert.equal(evRes.events[0].meetLink, "https://meet.google.com/aaa-bbbb-ccc");
      assert.equal(evRes.events[0].selfResponseStatus, "needsAction");
      assert.equal(evRes.events[1].allDay, true);
      assert.equal(evRes.events[1].displayEndDate, "2026-12-28");

      const created = await client.createEvent("primary", {
        summary: "Sprint Planning",
        start: "2026-12-26T14:00:00+08:00",
        end: "2026-12-26T15:00:00+08:00",
        addMeetLink: true,
        attendees: ["alex@example.com"],
      });
      assert.equal(created.id, "ev_new");
      assert.equal(created.meetLink, "https://meet.google.com/new-meet-123");

      const allDay = await client.createEvent("primary", {
        summary: "Holiday",
        allDay: true,
        start: "2026-12-30",
        end: "2026-12-30",
        endInclusive: true,
      });
      assert.equal(allDay.start, "2026-12-30");
      assert.equal(allDay.end, "2026-12-31");
      assert.equal(allDay.displayEndDate, "2026-12-30");

      const rsvped = await client.rsvpEvent("primary", "ev1", "accepted");
      assert.equal(rsvped.selfResponseStatus, "accepted");

      const fb = await client.queryFreeBusy({
        timeMin: "2026-12-26T09:00:00Z",
        timeMax: "2026-12-26T14:00:00Z",
        calendarIds: ["primary"],
        minDurationMinutes: 30,
      });
      assert.equal(fb.mergedBusy.length, 1);
      assert.equal(fb.freeSlots.length, 2);
      assert.equal(fb.freeSlots[0].durationMinutes, 60);
      assert.equal(fb.freeSlots[1].durationMinutes, 120);
    } finally {
      auth.dispose();
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it("computes free slots accurately when intervals overlap or touch bounds", () => {
    const slots = computeFreeSlots({
      timeMin: "2026-12-26T08:00:00Z",
      timeMax: "2026-12-26T12:00:00Z",
      busy: [
        { start: "2026-12-26T08:00:00Z", end: "2026-12-26T09:00:00Z" },
        { start: "2026-12-26T09:15:00Z", end: "2026-12-26T10:30:00Z" },
      ],
      minDurationMinutes: 30,
    });
    assert.equal(slots.length, 1);
    assert.equal(slots[0].start, "2026-12-26T10:30:00.000Z");
    assert.equal(slots[0].durationMinutes, 90);
  });
});
