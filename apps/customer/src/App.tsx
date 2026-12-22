import {
  type CourierClient,
  type CustomerAccess,
  type CustomerCredentials,
  type CustomerSignUp,
  createCourierClient,
  onSignedOut,
  refreshWhileActive,
  resumeCustomerSession,
  signInAsCustomer,
  signOutAsCustomer,
  signUpAsCustomer,
  withRefusedNotice,
} from "@courier/api-client";
import Mapbox from "@rnmapbox/maps";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, StyleSheet, Text } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { AccountTab } from "./AccountTab";
import { readAppBackend } from "./backend";
import { customerMessage } from "./customer-message";
import { sessionStorage } from "./device-storage";
import { type MapSetup, mapSetup } from "./mapbox";
import { OrdersTab } from "./OrdersTab";
import { ShopTab } from "./ShopTab";
import { SignIn } from "./SignIn";
import { type Tab, Tabs } from "./Tabs";
import { clearCart, useCart } from "./use-cart";

export function App() {
  const setup = useMemo(() => {
    try {
      const { backend, mapboxToken } = readAppBackend();
      if (mapboxToken) Mapbox.setAccessToken(mapboxToken);
      return {
        client: createCourierClient(backend, { sessionStorage }),
        maps: mapSetup(mapboxToken, fetch),
      };
    } catch (error) {
      return { error: messageOf(error) };
    }
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <StatusBar style="dark" />
        <Text style={styles.title}>Courier</Text>
        {"error" in setup ? (
          <Text style={styles.error}>{setup.error}</Text>
        ) : (
          <Session client={setup.client} maps={setup.maps} />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

type SessionState =
  | { readonly status: "checking" }
  | (CustomerAccess & { readonly notice?: string | undefined });

const REFUSED_NOTICE = "This account cannot use the customer app.";

function Session({ client, maps }: { client: CourierClient; maps: MapSetup }) {
  const [session, setSession] = useState<SessionState>({ status: "checking" });
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("Shop");
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const {
    cart,
    change: changeCart,
    startNewCart,
    unconfirmed,
    hold,
  } = useCart(session.status === "customer" ? session.account.id : null);

  useEffect(() => refreshWhileActive(client, AppState), [client]);

  useEffect(() => {
    let live = true;
    void resumeCustomerSession(client)
      .then((access) => {
        if (access.status !== "customer") clearCart();
        return access;
      })
      .catch(
        (error): SessionState => ({
          status: "signed-out",
          notice: customerMessage(error),
        }),
      )
      .then((access) => {
        if (live) setSession(withRefusedNotice(access, REFUSED_NOTICE));
      });
    return () => {
      live = false;
    };
  }, [client]);

  useEffect(
    () =>
      onSignedOut(client, (reason) => {
        clearCart();
        setSession((current) =>
          current.status === "customer"
            ? withRefusedNotice({ status: reason }, REFUSED_NOTICE)
            : current,
        );
      }),
    [client],
  );

  const enter = useCallback(async (attempt: () => Promise<CustomerAccess>) => {
    setBusy(true);
    try {
      setTab("Shop");
      setOpenOrderId(null);
      setSession(withRefusedNotice(await attempt(), REFUSED_NOTICE));
    } catch (error) {
      setSession({ status: "signed-out", notice: customerMessage(error) });
    } finally {
      setBusy(false);
    }
  }, []);

  const signIn = useCallback(
    (credentials: CustomerCredentials) =>
      void enter(() => signInAsCustomer(client, credentials)),
    [client, enter],
  );
  const signUp = useCallback(
    (details: CustomerSignUp) => void enter(() => signUpAsCustomer(client, details)),
    [client, enter],
  );

  const signOut = useCallback(async () => {
    setBusy(true);
    try {
      await signOutAsCustomer(client);
    } finally {
      clearCart();
      setSession({ status: "signed-out" });
      setBusy(false);
    }
  }, [client]);

  if (session.status === "checking")
    return <Text style={styles.detail}>Checking session…</Text>;

  if (session.status !== "customer") {
    return (
      <SignIn notice={session.notice} busy={busy} onSignIn={signIn} onSignUp={signUp} />
    );
  }

  return (
    <Tabs current={tab} onChange={setTab}>
      {tab === "Shop" ? (
        <ShopTab
          client={client}
          maps={maps}
          saved={cart}
          unconfirmed={unconfirmed}
          onUnconfirmed={hold}
          onCartChange={changeCart}
          onPlaced={(orderId) => {
            startNewCart();
            setOpenOrderId(orderId);
            setTab("Orders");
          }}
        />
      ) : tab === "Orders" ? (
        <OrdersTab
          client={client}
          openOrderId={openOrderId}
          onOpenOrder={setOpenOrderId}
        />
      ) : (
        <AccountTab
          client={client}
          maps={maps}
          account={session.account}
          onAccountChange={(account) => setSession({ status: "customer", account })}
          signingOut={busy}
          onSignOut={() => void signOut()}
        />
      )}
    </Tabs>
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#ffffff" },
  title: { fontSize: 20, fontWeight: "600", padding: 16 },
  detail: { padding: 16 },
  error: { color: "#b00020", padding: 16, fontFamily: "monospace" },
});
