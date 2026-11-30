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

function serverAnswering(rpc: Response) {
  const fetch = vi.fn((input: RequestInfo | URL) =>
    Promise.resolve(
      String(input).includes("/rest/v1/rpc/")
        ? rpc.clone()
        : new Response(null, { status: 204 }),
    ),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const refusal = json(403, {
  code: "42501",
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
