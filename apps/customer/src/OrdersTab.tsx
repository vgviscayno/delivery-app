import {
  type CourierClient,
  fetchOrders,
  isAccountRefusal,
  type ListedOrder,
  type OrdersPage,
} from "@courier/api-client";
import { pesoLabel } from "@courier/domain";
import { useRef, useState } from "react";
import { Pressable, SectionList, StyleSheet, Text, View } from "react-native";
import { customerMessage } from "./customer-message";
import { deliveryDayLabel } from "./delivery-day";
import { OrderScreen } from "./OrderScreen";
import { useLoaded } from "./use-loaded";

type ReadFrom = (client: CourierClient, shown: OrdersPage) => Promise<OrdersPage>;

const readFirstPage = (client: CourierClient) => fetchOrders(client);

export function OrdersTab({
  client,
  openOrderId,
  onOpenOrder,
}: {
  client: CourierClient;
  openOrderId: string | null;
  onOpenOrder: (orderId: string | null) => void;
}) {
  const [orders, setOrders] = useLoaded(client, readFirstPage);

  const latest = useRef<OrdersPage>(undefined);

  const update = async (initial: OrdersPage, read: ReadFrom): Promise<void> => {
    const shown = latest.current ?? initial;
    const next = await read(client, shown);
    if ((latest.current ?? initial) !== shown) return update(initial, read);
    latest.current = next;
    setOrders(next);
  };

  const close = () => {
    onOpenOrder(null);
    if (orders.state === "ready") {
      void update(orders.value, rereadShown).catch(console.warn);
    }
  };

  return (
    <View style={styles.tab}>
      {orders.state === "loading" ? (
        <Text style={styles.detail}>Opening your Orders…</Text>
      ) : orders.state === "error" ? (
        <Text style={styles.detail}>{orders.message}</Text>
      ) : (
        <OrderList
          page={orders.value}
          onShowOlder={() => update(orders.value, readOlder)}
          onOpen={onOpenOrder}
        />
      )}
      {openOrderId && (
        <OrderScreen client={client} orderId={openOrderId} onClose={close} />
      )}
    </View>
  );
}

function OrderList({
  page,
  onShowOlder,
  onOpen,
}: {
  page: OrdersPage;
  onShowOlder: () => Promise<void>;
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
        page.nextBefore === null ? undefined : <OlderOrders onShowOlder={onShowOlder} />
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

function OlderOrders({ onShowOlder }: { onShowOlder: () => Promise<void> }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  const load = async () => {
    setLoading(true);
    setError(undefined);
    try {
      await onShowOlder();
    } catch (failure) {
      if (!isAccountRefusal(failure)) setError(customerMessage(failure));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.older}>
      {error && (
        <Text accessible accessibilityRole="alert">
          {error}
        </Text>
      )}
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

async function readOlder(client: CourierClient, shown: OrdersPage): Promise<OrdersPage> {
  if (shown.nextBefore === null) return shown;
  const older = await fetchOrders(client, shown.nextBefore);
  const moved = new Set(older.past.map((order) => order.id));
  return {
    active: shown.active.filter((order) => !moved.has(order.id)),
    past: [...shown.past, ...older.past],
    nextBefore: older.nextBefore,
  };
}

async function rereadShown(
  client: CourierClient,
  shown: OrdersPage,
): Promise<OrdersPage> {
  let fresh = await readFirstPage(client);
  while (fresh.nextBefore !== null && fresh.past.length < shown.past.length) {
    fresh = await readOlder(client, fresh);
  }
  return fresh;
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
