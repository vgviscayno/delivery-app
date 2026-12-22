import {
  type CourierClient,
  fetchOrders,
  isAccountRefusal,
  type ListedOrder,
  type OrdersPage,
} from "@courier/api-client";
import { pesoLabel } from "@courier/domain";
import { useState } from "react";
import { Pressable, SectionList, StyleSheet, Text, View } from "react-native";
import { customerMessage } from "./customer-message";
import { deliveryDayLabel } from "./delivery-day";
import { OrderScreen } from "./OrderScreen";
import { useLoaded } from "./use-loaded";

const readFirstPage = (client: CourierClient) => fetchOrders(client);

export function OrdersTab({
  client,
  openOrder,
  onOpenOrder,
}: {
  client: CourierClient;
  openOrder: string | null;
  onOpenOrder: (orderId: string | null) => void;
}) {
  const [orders, setOrders] = useLoaded(client, readFirstPage);

  const close = () => {
    onOpenOrder(null);
    if (orders.state !== "ready") return;
    const shown = orders.value;
    void readFirstPage(client)
      .then((fresh) => setOrders(caughtUp(shown, fresh)))
      .catch(console.warn);
  };

  return (
    <View style={styles.tab}>
      {orders.state === "loading" ? (
        <Text style={styles.detail}>Opening your Orders…</Text>
      ) : orders.state === "error" ? (
        <Text style={styles.detail}>{orders.message}</Text>
      ) : (
        <OrderList
          client={client}
          page={orders.value}
          onPage={setOrders}
          onOpen={onOpenOrder}
        />
      )}
      {openOrder && <OrderScreen client={client} orderId={openOrder} onClose={close} />}
    </View>
  );
}

function OrderList({
  client,
  page,
  onPage,
  onOpen,
}: {
  client: CourierClient;
  page: OrdersPage;
  onPage: (page: OrdersPage) => void;
  onOpen: (orderId: string) => void;
}) {
  const sections = [
    { title: "Active", data: page.active },
    { title: "Past", data: page.past },
  ].filter((section) => section.data.length > 0);

  return (
    <SectionList
      sections={sections}
      keyExtractor={(order) => order.id}
      contentContainerStyle={styles.list}
      ListEmptyComponent={<Text>No orders yet.</Text>}
      renderSectionHeader={({ section }) => (
        <Text style={styles.section} accessible accessibilityRole="header">
          {section.title}
        </Text>
      )}
      renderItem={({ item }) => <OrderRow order={item} onOpen={() => onOpen(item.id)} />}
      ListFooterComponent={
        page.nextPage === null ? undefined : (
          <OlderOrders
            client={client}
            page={page}
            before={page.nextPage}
            onPage={onPage}
          />
        )
      }
    />
  );
}

function OrderRow({ order, onOpen }: { order: ListedOrder; onOpen: () => void }) {
  const day = deliveryDayLabel(order.deliveryDay);
  const count = `${order.lineCount} ${order.lineCount === 1 ? "item" : "items"}`;
  const total = pesoLabel(order.totalCentavos, order.priceStatus === "provisional");
  return (
    <Pressable
      style={[styles.row, order.cancelled && styles.cancelled]}
      accessibilityRole="button"
      accessibilityLabel={[day, order.statusLabel, count, total].join(", ")}
      onPress={onOpen}
    >
      <View style={styles.what}>
        <Text style={[styles.status, order.cancelled && styles.cancelledStatus]}>
          {order.statusLabel}
        </Text>
        <Text style={styles.note}>
          {day} · {count}
        </Text>
      </View>
      <Text style={styles.total}>{total}</Text>
    </Pressable>
  );
}

function OlderOrders({
  client,
  page,
  before,
  onPage,
}: {
  client: CourierClient;
  page: OrdersPage;
  before: string;
  onPage: (page: OrdersPage) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  const load = async () => {
    setLoading(true);
    setError(undefined);
    try {
      onPage(withOlder(page, await fetchOrders(client, before)));
    } catch (failure) {
      if (!isAccountRefusal(failure)) setError(customerMessage(failure));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.older}>
      {error && <Text accessibilityRole="alert">{error}</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: loading }}
        disabled={loading}
        onPress={() => void load()}
        hitSlop={12}
      >
        <Text style={styles.olderLabel}>
          {loading ? "Loading older orders…" : "Show older orders"}
        </Text>
      </Pressable>
    </View>
  );
}

function withOlder(shown: OrdersPage, older: OrdersPage): OrdersPage {
  const moved = new Set(older.past.map((order) => order.id));
  return {
    active: shown.active.filter((order) => !moved.has(order.id)),
    past: [...shown.past, ...older.past],
    nextPage: older.nextPage,
  };
}

function caughtUp(shown: OrdersPage, fresh: OrdersPage): OrdersPage {
  const known = new Set([...fresh.active, ...fresh.past].map((order) => order.id));
  const older = shown.past.filter((order) => !known.has(order.id));
  return {
    active: fresh.active,
    past: [...fresh.past, ...older],
    nextPage: older.length > 0 ? shown.nextPage : fresh.nextPage,
  };
}

const styles = StyleSheet.create({
  tab: { flex: 1 },
  detail: { padding: 16 },
  list: { padding: 16, gap: 10 },
  section: { fontSize: 15, fontWeight: "700", paddingTop: 8 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#e2e5e9",
  },
  cancelled: { opacity: 0.55 },
  what: { flexShrink: 1, gap: 4 },
  status: { fontSize: 15, fontWeight: "600" },
  cancelledStatus: { fontWeight: "400" },
  note: { fontSize: 13, color: "#5f6670" },
  total: { fontSize: 15 },
  older: { alignItems: "center", gap: 8, paddingVertical: 12 },
  olderLabel: { fontSize: 15, fontWeight: "600", color: "#1f5fbf" },
});
