import { type CourierClient, takeRefusal } from "./client.js";

export type SignOutReason = "refused" | "signed-out";

export interface AppStateSource {
  readonly currentState: string | null | undefined;
  addEventListener(type: "change", listener: (state: string) => void): { remove(): void };
}

export function refreshWhileActive(client: CourierClient, appState: AppStateSource) {
  if (appState.currentState === "active") void client.auth.startAutoRefresh();
  const subscription = appState.addEventListener("change", (state) => {
    if (state === "active") void client.auth.startAutoRefresh();
    else void client.auth.stopAutoRefresh();
  });
  return () => subscription.remove();
}

export function onSignedOut(
  client: CourierClient,
  listener: (reason: SignOutReason) => void,
) {
  const { data } = client.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") listener(takeRefusal(client) ? "refused" : "signed-out");
  });
  return () => data.subscription.unsubscribe();
}

export function withRefusedNotice<A extends { readonly status: string }>(
  access: A,
  notice: string,
): A | (A & { readonly notice: string }) {
  return access.status === "refused" ? { ...access, notice } : access;
}
