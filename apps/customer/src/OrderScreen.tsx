import { type CourierClient, fetchOrder, type Order } from "@courier/api-client";
import { estimatedPeso, formatPeso, formatWeight } from "@courier/domain";
import { useCallback } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { addressLines } from "./address-lines";
import { useLoaded } from "./use-loaded";

export function OrderScreen({
  client,
  orderId,
  onClose,
}: {
  client: CourierClient;
  orderId: string;
  onClose: () => void;
}) {
  const read = useCallback((c: CourierClient) => fetchOrder(c, orderId), [orderId]);
  const [order] = useLoaded(client, read);

  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.heading}>Order placed</Text>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
            <Text style={styles.closeLabel}>Done</Text>
          </Pressable>
        </View>
        {order.state === "loading" ? (
          <Text style={styles.body}>Opening your Order…</Text>
        ) : order.state === "error" ? (
          <Text style={styles.body}>{order.message}</Text>
        ) : (
          <Placed order={order.value} />
        )}
      </View>
    </Modal>
  );
}

function Placed({ order }: { order: Order }) {
  const goods = order.lines.reduce((sum, line) => sum + line.provisionalTotalCentavos, 0);
  const estimated = order.lines.some((line) => line.price.type === "per_weight");
  const peso = estimated ? estimatedPeso : formatPeso;
  const where = addressLines(order.address);

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Text style={styles.note}>For delivery today, {order.deliveryDay}. Received.</Text>
      {order.lines.map((line) => (
        <View key={line.productId} style={styles.row}>
          <Text style={styles.name}>
            {line.name}{" "}
            {line.price.type === "per_weight"
              ? `~${formatWeight(line.amount)}`
              : `${line.amount} ×`}
          </Text>
          <Text>
            {line.price.type === "per_weight"
              ? estimatedPeso(line.provisionalTotalCentavos)
              : formatPeso(line.provisionalTotalCentavos)}
          </Text>
        </View>
      ))}
      <View style={styles.row}>
        <Text style={styles.note}>Delivery fee</Text>
        <Text style={styles.note}>{formatPeso(order.deliveryFeeCentavos)}</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.total}>Total</Text>
        <Text style={styles.total}>{peso(goods + order.deliveryFeeCentavos)}</Text>
      </View>
      <Text style={styles.section}>Deliver to {where.label}</Text>
      <Text style={styles.note}>{where.writtenAddress}</Text>
      {where.unit && <Text style={styles.note}>{where.unit}</Text>}
      <Text style={styles.note}>{where.arrivalContact}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#ffffff" },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e5e9",
  },
  heading: { fontSize: 20, fontWeight: "700" },
  closeLabel: { fontSize: 15, fontWeight: "600", color: "#1f5fbf" },
  body: { padding: 16, gap: 10 },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  name: { fontSize: 15, flexShrink: 1 },
  note: { fontSize: 13, color: "#5f6670" },
  total: { fontSize: 17, fontWeight: "700" },
  section: { fontSize: 15, fontWeight: "700", paddingTop: 8 },
});
