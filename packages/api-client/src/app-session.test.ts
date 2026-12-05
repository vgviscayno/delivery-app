import { afterEach, describe, expect, it, vi } from "vitest";
import { onSignedOut, withRefusedNotice } from "./app-session.js";
import { createCourierClient } from "./client.js";

const env = { supabaseUrl: "http://127.0.0.1:54321", supabaseAnonKey: "anon-key" };

function json(status: number, body: object) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sessionFor(email: string) {
  return json(200, {
    access_token: "access-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: "refresh-token",
    user: { id: "u0000000-0000-4000-8000-000000000001", aud: "authenticated", email },
  });
}

function serverAnswering(rpc: Response) {
  const fetch = vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/rest/v1/rpc/")) return Promise.resolve(rpc.clone());
    if (url.includes("/auth/v1/token"))
      return Promise.resolve(sessionFor("lia@example.com"));
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const refusal = json(403, {
  code: "PT403",
  message: "only an active customer may use the customer app",
});

describe("onSignedOut", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("signs out on this device when the server refuses the account, and says it was refused", async () => {
    serverAnswering(refusal);
    const client = createCourierClient(env);
    const listener = vi.fn();
    onSignedOut(client, listener);

    await client.rpc("customer_addresses");

    await vi.waitFor(() => expect(listener).toHaveBeenCalledWith("refused"));
  });

  it("tells every listener the account was refused", async () => {
    serverAnswering(refusal);
    const client = createCourierClient(env);
    const first = vi.fn();
    const second = vi.fn();
    onSignedOut(client, first);
    onSignedOut(client, second);

    await client.rpc("customer_addresses");

    await vi.waitFor(() => expect(second).toHaveBeenCalledWith("refused"));
    expect(first).toHaveBeenCalledWith("refused");
  });

  it("forgets a refusal once someone signs in again", async () => {
    serverAnswering(refusal);
    const client = createCourierClient(env);
    const listener = vi.fn();
    onSignedOut(client, listener);
    await client.rpc("customer_addresses");
    await vi.waitFor(() => expect(listener).toHaveBeenCalledWith("refused"));

    await client.auth.signInWithPassword({ email: "lia@example.com", password: "pw" });
    await client.auth.signOut({ scope: "local" });

    expect(listener).toHaveBeenLastCalledWith("signed-out");
  });

  it("says the session ended when the customer signs out", async () => {
    serverAnswering(refusal);
    const client = createCourierClient(env);
    const listener = vi.fn();
    onSignedOut(client, listener);

    await client.auth.signOut({ scope: "local" });

    expect(listener).toHaveBeenCalledWith("signed-out");
  });

  it("keeps the session when the server fails for any other reason", async () => {
    serverAnswering(json(404, { code: "P0002", message: "there is no Address" }));
    const client = createCourierClient(env);
    const listener = vi.fn();
    onSignedOut(client, listener);

    await client.rpc("delete_address", { id: "a0000000-0000-4000-8000-000000000001" });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(listener).not.toHaveBeenCalled();
  });

  it("keeps the session when Postgres itself denies a call, as for a missing grant", async () => {
    serverAnswering(
      json(403, {
        code: "42501",
        message: "permission denied for function server_clock",
      }),
    );
    const client = createCourierClient(env);
    const listener = vi.fn();
    onSignedOut(client, listener);

    await client.rpc("server_clock");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(listener).not.toHaveBeenCalled();
  });
});

describe("withRefusedNotice", () => {
  it("adds the notice to a refusal", () => {
    expect(withRefusedNotice({ status: "refused" }, "Not for you.")).toEqual({
      status: "refused",
      notice: "Not for you.",
    });
  });

  it("leaves any other access alone", () => {
    expect(withRefusedNotice({ status: "signed-out" }, "Not for you.")).toEqual({
      status: "signed-out",
    });
  });
});
