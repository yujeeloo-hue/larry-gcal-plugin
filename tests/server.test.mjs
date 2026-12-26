// Integration tests for the stdio JSON-RPC 2.0 MCP server (`src/server.mjs`).

import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { createGCalPluginServer } from "../src/server.mjs";

describe("createGCalPluginServer MCP RPC", () => {
  it("handles initialize, tools/list, resources/read, and signed-out panel_get_state", async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "gcal-srv-"));
    const sent = [];
    const srv = await createGCalPluginServer({
      dataDir: dir,
      send: (msg) => sent.push(msg),
      env: {},
    });

    try {
      await srv.handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "test" } } });
      const init = sent.pop().result;
      assert.equal(init.serverInfo.name, "gcal");
      const ep = init.capabilities.extensions["online.larryagent/ui"].entrypoints[0];
      assert.equal(ep.surface, "aux_pane");
      assert.equal(ep.title, "Calendar");
      assert.equal(ep.resourceUri, "ui://gcal/pane.html");

      await srv.handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" });
      const tools = sent.pop().result.tools;
      const modelTools = tools.filter((t) => !t._meta?.ui?.visibility);
      const appTools = tools.filter((t) => t._meta?.ui?.visibility?.includes("app"));
      assert.ok(modelTools.some((t) => t.name === "gcal_list_events"));
      assert.ok(modelTools.some((t) => t.name === "gcal_create_event"));
      assert.ok(modelTools.some((t) => t.name === "gcal_free_busy"));
      assert.ok(modelTools.some((t) => t.name === "gcal_rsvp_event"));
      assert.ok(appTools.some((t) => t.name === "panel_get_state"));
      assert.ok(appTools.some((t) => t.name === "panel_rsvp_event"));
      assert.ok(appTools.some((t) => t.name === "panel_get_context_payload"));

      await srv.handleMessage({ jsonrpc: "2.0", id: 3, method: "resources/read", params: { uri: "ui://gcal/pane.html" } });
      const res = sent.pop().result.contents[0];
      assert.equal(res.mimeType, "text/html;profile=mcp-app");
      assert.ok(res.text.includes("<!doctype html>"));
      assert.deepEqual(res._meta.ui.csp.resourceDomains, ["https://lh3.googleusercontent.com"]);

      await srv.handleMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "panel_get_state", arguments: {} } });
      const state = JSON.parse(sent.pop().result.content[0].text);
      assert.equal(state.mode, "signed_out");
      assert.equal(state.auth.signedIn, false);
    } finally {
      srv.dispose();
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it("handles signed-in model and panel tool calls end-to-end", async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "gcal-srv-auth-"));
    const sent = [];
    const mockFetch = async (url, init = {}) => {
      const u = String(url);
      if (u.includes("/users/me/calendarList")) {
        return new Response(JSON.stringify({
          items: [{ id: "me@example.com", summary: "My Calendar", primary: true, accessRole: "owner", backgroundColor: "#039be5", timeZone: "Asia/Shanghai" }],
        }), { status: 200 });
      }
      if (u.includes("/users/me/settings")) {
        return new Response(JSON.stringify({ items: [{ id: "timezone", value: "Asia/Shanghai" }] }), { status: 200 });
      }
      if (u.includes("/events?") && (!init.method || init.method === "GET")) {
        return new Response(JSON.stringify({
          summary: "My Calendar",
          items: [
            { id: "e1", summary: "Morning Standup", start: { dateTime: "2026-12-26T09:30:00+08:00" }, end: { dateTime: "2026-12-26T10:00:00+08:00" } },
          ],
        }), { status: 200 });
      }
      if (u.includes("/events/e1") && (!init.method || init.method === "GET")) {
        return new Response(JSON.stringify({
          id: "e1", summary: "Morning Standup", description: "Daily sync",
          start: { dateTime: "2026-12-26T09:30:00+08:00" }, end: { dateTime: "2026-12-26T10:00:00+08:00" },
        }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };

    const srv = await createGCalPluginServer({
      dataDir: dir,
      send: (msg) => sent.push(msg),
      fetchImpl: mockFetch,
      env: {},
    });

    try {
      await srv.store.upsertAccount({ email: "me@example.com", name: "Me", accessToken: "tok_test", expiresAt: Date.now() + 3600_000 });

      await srv.handleMessage({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "gcal_get_status", arguments: {} } });
      const status = JSON.parse(sent.pop().result.content[0].text);
      assert.equal(status.signedIn, true);
      assert.equal(status.timeZone, "Asia/Shanghai");
      assert.equal(status.calendarCount, 1);

      await srv.handleMessage({ jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "panel_get_state", arguments: {} } });
      const panelState = JSON.parse(sent.pop().result.content[0].text);
      assert.equal(panelState.mode, "signed_in");
      assert.equal(panelState.calendars.length, 1);
      assert.equal(panelState.events.length, 1);
      assert.equal(panelState.events[0].summary, "Morning Standup");

      await srv.handleMessage({
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: { name: "panel_get_context_payload", arguments: { kind: "event", calendarId: "me@example.com", eventId: "e1" } },
      });
      const ctx = JSON.parse(sent.pop().result.content[0].text);
      assert.equal(ctx.ok, true);
      assert.equal(ctx.label, "Morning Standup");
      assert.ok(ctx.text.includes("Daily sync"));
    } finally {
      srv.dispose();
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });
});
