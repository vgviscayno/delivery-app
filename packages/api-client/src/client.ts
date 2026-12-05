import type { BackendEnv } from "@courier/config";
import type { Database } from "@courier/domain";
import {
  createClient,
  type SupabaseClient,
  type SupportedStorage,
} from "@supabase/supabase-js";

export type CourierClient = SupabaseClient<Database>;

export interface CourierClientOptions {
  readonly sessionStorage?: SupportedStorage;
}

export const REFUSED = "PT403";

const refusedClients = new WeakSet<CourierClient>();

export function createCourierClient(
  env: BackendEnv,
  { sessionStorage }: CourierClientOptions = {},
): CourierClient {
  const signOutWhenRefused: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    if (!response.ok && (await isRefusalResponse(response))) {
      refusedClients.add(client);
      void client.auth.signOut({ scope: "local" });
    }
    return response;
  };

  const client = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    global: { fetch: signOutWhenRefused },
    ...(sessionStorage && {
      auth: {
        storage: sessionStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    }),
  });
  client.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN") refusedClients.delete(client);
  });
  return client;
}

export function wasRefused(client: CourierClient): boolean {
  return refusedClients.has(client);
}

export function isAccountRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.code === REFUSED;
}

async function isRefusalResponse(response: Response): Promise<boolean> {
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  return (
    typeof body === "object" && body !== null && "code" in body && body.code === REFUSED
  );
}

export const NETWORK_FAILURE = "network_failure";

export class ApiError extends Error {
  readonly code: string | undefined;

  constructor(
    readonly operation: string,
    cause: { message: string; code?: string | undefined; name?: string | undefined },
  ) {
    super(`${operation} failed: ${cause.message}`);
    this.name = "ApiError";
    this.code = isNetworkFailure(cause) ? NETWORK_FAILURE : cause.code || undefined;
  }
}

function isNetworkFailure(cause: { message: string; name?: string | undefined }) {
  return (
    cause.name === "AuthRetryableFetchError" ||
    /network request failed|fetch failed/i.test(cause.message)
  );
}
