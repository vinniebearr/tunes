// A tiny in-memory stand-in for the parts of Supabase that Tunes uses
// (GoTrue email/password auth + PostgREST on the user_data table).
// For local testing only: `npm run mock-supabase`, then use
// URL http://localhost:54321 and anon key "local-anon-key" in Settings.
// Test account used in local testing (exists only in this in-memory mock):
//   email: tester@tunes.test   password: test-pass-123
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.PORT || 54321);
const ANON = "local-anon-key";
const users = new Map(); // email -> { id, email, password }
const tokens = new Map(); // access/refresh token -> user id
const rows = new Map(); // user_id -> { user_id, data, updated_at }

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, prefer",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const send = (res, status, body) => {
  res.writeHead(status, { ...cors, "Content-Type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
};
const readBody = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b ? JSON.parse(b) : {})); });
const session = (u) => {
  const access = "at-" + randomUUID(), refresh = "rt-" + randomUUID();
  tokens.set(access, u.id); tokens.set(refresh, u.id);
  return { access_token: access, refresh_token: refresh, expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user: { id: u.id, email: u.email } };
};

createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204);
  const url = new URL(req.url, "http://x");
  if (req.headers.apikey !== ANON) return send(res, 401, { message: "Invalid API key" });
  console.log(req.method, url.pathname + url.search);

  if (url.pathname === "/auth/v1/signup") {
    const { email, password } = await readBody(req);
    if (users.has(email)) return send(res, 422, { msg: "User already registered" });
    const u = { id: randomUUID(), email, password };
    users.set(email, u);
    return send(res, 200, session(u));
  }
  if (url.pathname === "/auth/v1/token") {
    const body = await readBody(req);
    if (url.searchParams.get("grant_type") === "password") {
      const u = users.get(body.email);
      if (!u || u.password !== body.password) return send(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials" });
      return send(res, 200, session(u));
    }
    const id = tokens.get(body.refresh_token);
    const u = [...users.values()].find((x) => x.id === id);
    return u ? send(res, 200, session(u)) : send(res, 400, { error_description: "Invalid refresh token" });
  }
  if (url.pathname === "/auth/v1/logout") return send(res, 204);

  if (url.pathname === "/rest/v1/user_data") {
    const uid = tokens.get((req.headers.authorization || "").replace("Bearer ", ""));
    if (!uid) return send(res, 401, { message: "JWT invalid" });
    if (req.method === "GET") {
      const want = (url.searchParams.get("user_id") || "").replace("eq.", "");
      // Row-level security: you only ever see your own row.
      return send(res, 200, want === uid && rows.has(uid) ? [rows.get(uid)] : []);
    }
    if (req.method === "POST") {
      const body = await readBody(req);
      if (body.user_id !== uid) return send(res, 403, { message: "new row violates row-level security policy" });
      rows.set(uid, body);
      return send(res, 201);
    }
  }
  send(res, 404, { message: "Not found" });
}).listen(PORT, () => console.log(`mock supabase on http://localhost:${PORT}`));
