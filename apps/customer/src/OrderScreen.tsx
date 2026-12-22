import {
  type CourierClient,
  type FinalOrder,
  fetchOrder,
  fetchShopSettings,
  type Order,
} from "@courier/api-client";
import {
  amountLabel,
  estimatedPeso,
  formatPeso,
  formatPhilippinePhone,
  formatWeight,
  pesoLabel,
} from "@courier/domain";
import { useCallback, useState } from "react";
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { addressLines } from "./address-lines";
import { deliveryDayLabel } from "./delivery-day";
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
          <Text style={styles.heading}>Your order</Text>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
            <Text style={styles.link}>Close</Text>
          </Pressable>
        </View>
        {order.state === "loading" ? (
          <Text style={styles.body}>Opening your Order…</Text>
        ) : order.state === "error" ? (
          <Text style={styles.body}>{order.message}</Text>
        ) : (
          <Detail client={client} order={order.value} />
        )}
      </View>
    </Modal>
  );
}

interface PricedLine {
  readonly productId: string;
  readonly what: string;
  readonly total: string;
}

function pricedLines(order: Order): readonly PricedLine[] {
  return order.priceStatus === "provisional"
    ? order.lines.map((line) => ({
        productId: line.productId,
        what: `${line.name} ${amountLabel(line)}`,
        total: pesoLabel(line.provisionalTotalCentavos, line.price.type === "per_weight"),
      }))
    : order.lines.map((line) => ({
        productId: line.productId,
        what: `${line.name} ${
          line.price.type === "per_weight"
            ? formatWeight(line.price.packedWeightGrams)
            : amountLabel(line)
        }`,
        total: formatPeso(line.finalTotalCentavos),
      }));
}

function Detail({ client, order }: { client: CourierClient; order: Order }) {
  const where = addressLines(order.address);

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Text style={styles.status}>{order.statusLabel}</Text>
      <Text style={styles.note}>
        For delivery on {deliveryDayLabel(order.deliveryDay)}
      </Text>
      {order.driverName !== null && (
        <Text style={styles.name}>Driver: {order.driverName}</Text>
      )}
      {pricedLines(order).map((line) => (
        <View key={line.productId} style={styles.row}>
          <Text style={styles.name}>{line.what}</Text>
          <Text>{line.total}</Text>
        </View>
      ))}
      <View style={styles.row}>
        <Text style={styles.note}>Delivery fee</Text>
        <Text style={styles.note}>{formatPeso(order.deliveryFeeCentavos)}</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.total}>Total</Text>
        <Text style={styles.total}>
          {pesoLabel(order.totalCentavos, order.priceStatus === "provisional")}
        </Text>
      </View>
      {order.priceStatus === "final" && <PriceDetails order={order} />}
      <Text style={styles.section}>Deliver to {where.label}</Text>
      <Text style={styles.note}>{where.writtenAddress}</Text>
      {where.unit && <Text style={styles.note}>{where.unit}</Text>}
      <Text style={styles.note}>{where.arrivalContact}</Text>
      <SomethingWrong client={client} />
    </ScrollView>
  );
}

function PriceDetails({ order }: { order: FinalOrder }) {
  const [expanded, setExpanded] = useState(false);
  const estimated = order.lines.some((line) => line.price.type === "per_weight");

  return (
    <View style={styles.disclosure}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        hitSlop={8}
      >
        <Text style={styles.link}>Price details</Text>
      </Pressable>
      {expanded && (
        <>
          {order.lines.map((line) => (
            <View key={line.productId} style={styles.row}>
              <View style={styles.compared}>
                <Text style={styles.name}>{line.name}</Text>
                {line.price.type === "per_weight" && (
                  <>
                    <Text style={styles.note}>
                      Ordered {amountLabel(line)}, packed{" "}
                      {formatWeight(line.price.packedWeightGrams)}
                    </Text>
                    <Text style={styles.note}>
                      {estimatedPeso(line.provisionalTotalCentavos)} →{" "}
                      {formatPeso(line.finalTotalCentavos)}
                    </Text>
                  </>
                )}
              </View>
              <Text>{changeLabel(line.moneyDeltaCentavos)}</Text>
            </View>
          ))}
          <View style={styles.row}>
            <Text style={styles.note}>Total when you ordered</Text>
            <Text style={styles.note}>
              {pesoLabel(order.provisionalTotalCentavos, estimated)}
            </Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.name}>Change in total</Text>
            <Text>{changeLabel(order.moneyDeltaCentavos)}</Text>
          </View>
        </>
      )}
    </View>
  );
}

function changeLabel(centavos: number): string {
  if (centavos === 0) return "No change";
  return `${centavos > 0 ? "+" : "−"}${formatPeso(Math.abs(centavos))}`;
}

function SomethingWrong({ client }: { client: CourierClient }) {
  const [asked, setAsked] = useState(false);

  return (
    <View style={styles.disclosure}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: asked }}
        onPress={() => setAsked(!asked)}
        hitSlop={8}
      >
        <Text style={styles.link}>Something wrong with this order?</Text>
      </Pressable>
      {asked && <ShopPhone client={client} />}
    </View>
  );
}

function ShopPhone({ client }: { client: CourierClient }) {
  const [settings] = useLoaded(client, fetchShopSettings);

  if (settings.state === "loading")
    return <Text style={styles.note}>Finding the shop's number…</Text>;
  if (settings.state === "error")
    return <Text style={styles.note}>{settings.message}</Text>;

  const phone = settings.value.shopPhone;
  if (phone === null)
    return <Text style={styles.note}>The shop hasn't added a phone number yet.</Text>;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => void Linking.openURL(`tel:${phone}`).catch(console.warn)}
      hitSlop={8}
    >
      <Text style={styles.link}>Call the shop on {formatPhilippinePhone(phone)}</Text>
    </Pressable>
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
  status: { fontSize: 17, fontWeight: "700" },
  link: { fontSize: 15, fontWeight: "600", color: "#1f5fbf" },
  body: { padding: 16, gap: 10 },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  compared: { flexShrink: 1, gap: 2 },
  name: { fontSize: 15, flexShrink: 1 },
  note: { fontSize: 13, color: "#5f6670" },
  total: { fontSize: 17, fontWeight: "700" },
  section: { fontSize: 15, fontWeight: "700", paddingTop: 8 },
  disclosure: { gap: 10, paddingTop: 8 },
});
