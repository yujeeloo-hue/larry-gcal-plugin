// Crash-safe atomic JSON store for Google Calendar auth & plugin preferences under ${PLUGIN_DATA}.
// Tokens and OAuth client secret are written with mode 0600 and never exposed in `toPublic()`.

import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const VALID_VIEWS = new Set(["agenda", "day", "week", "month"]);

const DEFAULT_STORE = {
  version: 1,
  activeEmail: "",
  oauthClientId: "",
  oauthClientSecret: "",
  oauthScopeMode: "calendar", // "calendar" | "calendar.readonly"
  weekStartsOn: 1, // 0 = Sunday, 1 = Monday
  defaultView: "week", // "agenda" | "day" | "week" | "month"
  hiddenCalendarsByEmail: {}, // { [email]: string[] }
  accounts: {}, // { [email]: { email, name, picture, method, accessToken, refreshToken, expiresAt, scopes, signedInAt } }
};

export class AuthStore {
  constructor(dataDir) {
    this.dataDir = path.resolve(dataDir);
    this.file = path.join(this.dataDir, "auth.json");
    this.data = structuredClone(DEFAULT_STORE);
    this._writeQueue = Promise.resolve();
  }

  async init() {
    await mkdir(this.dataDir, { recursive: true });
    try {
      const raw = await readFile(this.file, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        this.data = { ...structuredClone(DEFAULT_STORE), ...parsed };
        if (!this.data.accounts || typeof this.data.accounts !== "object" || Array.isArray(this.data.accounts)) {
          this.data.accounts = {};
        }
        if (
          !this.data.hiddenCalendarsByEmail ||
          typeof this.data.hiddenCalendarsByEmail !== "object" ||
          Array.isArray(this.data.hiddenCalendarsByEmail)
        ) {
          this.data.hiddenCalendarsByEmail = {};
        }
        if (this.data.weekStartsOn !== 0 && this.data.weekStartsOn !== 1) {
          this.data.weekStartsOn = 1;
        }
        if (!VALID_VIEWS.has(this.data.defaultView)) {
          this.data.defaultView = "week";
        }
        if (this.data.activeEmail && !this.data.accounts[this.data.activeEmail]) {
          this.data.activeEmail = Object.keys(this.data.accounts)[0] || "";
        }
      }
    } catch (err) {
      if (!err || err.code !== "ENOENT") {
        this.data = structuredClone(DEFAULT_STORE);
      }
    }
    return this;
  }

  getActiveAccount() {
    const email = this.data.activeEmail;
    if (email && this.data.accounts[email]) return this.data.accounts[email];
    const first = Object.keys(this.data.accounts)[0];
    return first ? this.data.accounts[first] : null;
  }

  isSignedIn() {
    const acct = this.getActiveAccount();
    return Boolean(acct && (acct.accessToken || acct.refreshToken));
  }

  getAccessToken() {
    return String(this.getActiveAccount()?.accessToken || "");
  }

  getRefreshToken() {
    return String(this.getActiveAccount()?.refreshToken || "");
  }

  getHiddenCalendarIds(email = "") {
    const key = String(email || this.getActiveAccount()?.email || "").trim().toLowerCase();
    if (!key) return [];
    const list = this.data.hiddenCalendarsByEmail[key];
    return Array.isArray(list) ? list.slice() : [];
  }

  async setCalendarHidden(calendarId, hidden, email = "") {
    const calId = String(calendarId || "").trim();
    const key = String(email || this.getActiveAccount()?.email || "").trim().toLowerCase();
    if (!calId || !key) return this.getHiddenCalendarIds(key);
    const set = new Set(this.getHiddenCalendarIds(key));
    if (hidden) set.add(calId);
    else set.delete(calId);
    this.data.hiddenCalendarsByEmail[key] = [...set];
    await this.save();
    return this.getHiddenCalendarIds(key);
  }

  async setPreferences({ weekStartsOn, defaultView } = {}) {
    if (weekStartsOn === 0 || weekStartsOn === 1) {
      this.data.weekStartsOn = weekStartsOn;
    }
    if (VALID_VIEWS.has(defaultView)) {
      this.data.defaultView = defaultView;
    }
    await this.save();
    return {
      weekStartsOn: this.data.weekStartsOn,
      defaultView: this.data.defaultView,
    };
  }

  getSecrets() {
    const list = [];
    if (this.data.oauthClientSecret) list.push(this.data.oauthClientSecret);
    for (const acct of Object.values(this.data.accounts)) {
      if (acct?.accessToken) list.push(acct.accessToken);
      if (acct?.refreshToken) list.push(acct.refreshToken);
    }
    return list;
  }

  save() {
    const snapshot = structuredClone(this.data);
    const task = this._writeQueue.then(async () => {
      await mkdir(this.dataDir, { recursive: true });
      const tmp = `${this.file}.${randomUUID()}.tmp`;
      await writeFile(tmp, JSON.stringify(snapshot, null, 2), { encoding: "utf8", mode: 0o600 });
      try { await chmod(tmp, 0o600); } catch { /* Windows ignores POSIX chmod */ }
      try {
        await rename(tmp, this.file);
      } catch (err) {
        await unlink(tmp).catch(() => {});
        throw err;
      }
    });
    this._writeQueue = task.catch(() => {});
    return task;
  }

  async setOAuthClient({ clientId, clientSecret, scopeMode }) {
    if (clientId !== undefined) this.data.oauthClientId = String(clientId || "").trim();
    if (clientSecret !== undefined) this.data.oauthClientSecret = String(clientSecret || "").trim();
    if (scopeMode === "calendar" || scopeMode === "calendar.readonly") {
      this.data.oauthScopeMode = scopeMode;
    }
    await this.save();
  }

  async upsertAccount({ email, name, picture, method, accessToken, refreshToken, expiresAt, scopes }) {
    const key = String(email || "").trim().toLowerCase();
    if (!key) throw new Error("Account email is required.");
    const prev = this.data.accounts[key] || {};
    this.data.accounts[key] = {
      email: key,
      name: String(name ?? prev.name ?? key.split("@")[0]),
      picture: String(picture ?? prev.picture ?? ""),
      method: method || prev.method || "oauth_pkce",
      accessToken: String(accessToken ?? prev.accessToken ?? ""),
      refreshToken: String(refreshToken ?? prev.refreshToken ?? ""),
      expiresAt: Number(expiresAt ?? prev.expiresAt ?? 0),
      scopes: Array.isArray(scopes) ? scopes.slice() : (Array.isArray(prev.scopes) ? prev.scopes.slice() : []),
      signedInAt: Date.now(),
    };
    this.data.activeEmail = key;
    await this.save();
    return this.toPublicAccount(this.data.accounts[key]);
  }

  async updateActiveTokens({ accessToken, refreshToken, expiresAt, scopes }) {
    const acct = this.getActiveAccount();
    if (!acct) return;
    if (accessToken) acct.accessToken = String(accessToken);
    if (refreshToken) acct.refreshToken = String(refreshToken);
    if (typeof expiresAt === "number" && Number.isFinite(expiresAt)) acct.expiresAt = expiresAt;
    if (Array.isArray(scopes) && scopes.length) acct.scopes = scopes.slice();
    await this.save();
  }

  async switchAccount(email) {
    const key = String(email || "").trim().toLowerCase();
    if (!key || !this.data.accounts[key]) {
      throw new Error(`Account not found: ${email}`);
    }
    this.data.activeEmail = key;
    await this.save();
    return this.toPublicAccount(this.data.accounts[key]);
  }

  async removeAccount(email) {
    const target = email ? String(email).trim().toLowerCase() : this.data.activeEmail;
    if (target && this.data.accounts[target]) {
      delete this.data.accounts[target];
    }
    if (!target || this.data.activeEmail === target) {
      this.data.activeEmail = Object.keys(this.data.accounts)[0] || "";
    }
    await this.save();
  }

  async clearAllSessions() {
    this.data.accounts = {};
    this.data.activeEmail = "";
    await this.save();
  }

  toPublicAccount(acct) {
    if (!acct) return null;
    return {
      email: acct.email,
      name: acct.name,
      picture: acct.picture,
      method: acct.method,
      scopes: Array.isArray(acct.scopes) ? acct.scopes.slice() : [],
      hasRefreshToken: Boolean(acct.refreshToken),
      expiresAt: acct.expiresAt || 0,
      signedInAt: acct.signedInAt || 0,
    };
  }

  toPublic() {
    const active = this.getActiveAccount();
    return {
      signedIn: this.isSignedIn(),
      account: this.toPublicAccount(active),
      accounts: Object.values(this.data.accounts).map((a) => this.toPublicAccount(a)),
      hasClientId: Boolean(this.data.oauthClientId),
      clientIdHint: this.data.oauthClientId ? maskClientId(this.data.oauthClientId) : "",
      hasClientSecret: Boolean(this.data.oauthClientSecret),
      scopeMode: this.data.oauthScopeMode || "calendar",
      weekStartsOn: this.data.weekStartsOn === 0 ? 0 : 1,
      defaultView: VALID_VIEWS.has(this.data.defaultView) ? this.data.defaultView : "week",
      hiddenCalendarIds: this.getHiddenCalendarIds(),
    };
  }
}

function maskClientId(id) {
  const s = String(id || "");
  if (s.length <= 18) return s;
  return `${s.slice(0, 12)}…${s.slice(-16)}`;
}
