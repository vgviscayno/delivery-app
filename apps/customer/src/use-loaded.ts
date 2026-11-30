import { type CourierClient, isAccountRefusal } from "@courier/api-client";
import { useEffect, useState } from "react";
import { customerMessage } from "./customer-message";

export type Loaded<T> =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly value: T }
  | { readonly state: "error"; readonly message: string };

export function useLoaded<T>(
  client: CourierClient,
  read: (client: CourierClient) => Promise<T>,
): readonly [Loaded<T>, (value: T) => void] {
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: "loading" });

  useEffect(() => {
    let live = true;
    void read(client)
      .then((value): Loaded<T> | null => ({ state: "ready", value }))
      .catch((error): Loaded<T> | null =>
        isAccountRefusal(error)
          ? null
          : { state: "error", message: customerMessage(error) },
      )
      .then((next) => {
        if (live && next) setLoaded(next);
      });
    return () => {
      live = false;
    };
  }, [client, read]);

  return [loaded, (value: T) => setLoaded({ state: "ready", value })];
}
