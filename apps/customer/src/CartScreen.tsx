import {
  ADDRESS_GONE,
  type Address,
  ApiError,
  type CourierClient,
  fetchAddresses,
  fetchCatalog,
  fetchShopSettings,
  isAccountRefusal,
  isOutcomeUnknown,
  type OrderSubmission,
  type SubmitFailure,
  type SubmitResult,
  submitOrder,
} from "@courier/api-client";
import {
  estimatedPeso,
  formatPeso,
  type Product,
  type ShopSettings,
  shelfPrice,
} from "@courier/domain";
import { useEffect, useEffectEvent, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { AddressEntry } from "./AddressEntry";
import { AmountPicker } from "./AmountPicker";
import { addressLines } from "./address-lines";
import {
  amountLabel,
  type Cart,
  type CartChange,
  type CartLine,
  cartTotal,
  changeAmount,
  type LineFlag,
  type LineFlags,
  lineTotalLabel,
  rateOf,
  refreshCart,
  refusalFlags,
  removeLine,
} from "./cart";
import { customerMessage } from "./customer-message";
import type { MapSetup } from "./mapbox";
import { type Loaded, useLoaded } from "./use-loaded";

interface CartScreenProps {
  readonly client: CourierClient;
  readonly maps: MapSetup;
  readonly cart: Cart;
  readonly idempotencyKey: string;
  readonly unconfirmed: OrderSubmission | null;
  readonly onUnconfirmed: (submission: OrderSubmission | null) => void;
  readonly onChange: CartChange;
  readonly onPlaced: (orderId: string) => void;
  readonly onClose: () => void;
}

export function CartScreen({
  client,
  maps,
  cart,
  idempotencyKey,
  unconfirmed,
  onUnconfirmed,
  onChange,
  onPlaced,
  onClose,
}: CartScreenProps) {
  const [addresses, setAddresses, reloadAddresses] = useLoaded(client, fetchAddresses);
  const [settings] = useLoaded(client, fetchShopSettings);
  const { products, refreshFailed } = useCatalogRefresh(client, onChange);
  const [chosen, setChosen] = useState<string | null>(null);
  const [refused, setRefused] = useState<readonly SubmitFailure[]>([]);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string>();

  if (addresses.state === "ready" && addresses.value.length === 0) {
    return (
      <Modal animationType="slide" onRequestClose={onClose}>
        <AddressEntry
          client={client}
          maps={maps}
          start={{ kind: "adding" }}
          onSaved={setAddresses}
          onClose={onClose}
        />
      </Modal>
    );
  }

  const address = addresses.state === "ready" ? deliverTo(addresses.value, chosen) : null;
  const flags = lineFlags(cart, products, refused);

  const locked = placing || unconfirmed !== null;

  const refuse = (failure: unknown) => {
    if (isAccountRefusal(failure)) return;
    if (failure instanceof ApiError && failure.code === ADDRESS_GONE) reloadAddresses();
    setError(customerMessage(failure));
  };

  const place = async () => {
    const submission =
      unconfirmed ?? (address && submissionOf(idempotencyKey, address, cart));
    if (!submission) return;
    setPlacing(true);
    setError(undefined);
    try {
      const result = await submitSurely(client, submission);
      onUnconfirmed(null);
      if (result.ok) onPlaced(result.orderId);
      else setRefused(result.failures);
    } catch (failure) {
      const unknown = isOutcomeUnknown(failure);
      onUnconfirmed(unknown ? submission : null);
      if (!unknown) refuse(failure);
    } finally {
      setPlacing(false);
    }
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.heading}>Cart</Text>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
            <Text style={styles.closeLabel}>Close</Text>
          </Pressable>
        </View>
        {refused.some((failure) => failure.kind === "today_closed") && (
          <Text style={styles.banner} accessibilityRole="alert">
            We're no longer delivering today.
          </Text>
        )}
        <FlatList
          data={cart}
          keyExtractor={(line) => line.productId}
          contentContainerStyle={styles.lines}
          ListEmptyComponent={<Text style={styles.note}>Your cart is empty.</Text>}
          ListHeaderComponent={refreshFailed ? <RefreshFailed /> : undefined}
          ListFooterComponent={
            cart.length > 0 ? (
              <DeliverTo
                addresses={addresses}
                chosen={address}
                locked={locked}
                onChoose={setChosen}
              />
            ) : undefined
          }
          renderItem={({ item }) => (
            <Line
              line={item}
              flag={flags[item.productId]}
              locked={locked}
              onAmount={(amount) =>
                onChange((current) => changeAmount(current, item.productId, amount))
              }
              onRemove={() => onChange((current) => removeLine(current, item.productId))}
            />
          )}
        />
        {cart.length > 0 && (
          <Footer
            cart={cart}
            settings={settings}
            error={unconfirmed ? UNCONFIRMED : error}
            placing={placing}
            retrying={unconfirmed !== null}
            canPlace={address !== null}
            onPlace={() => void place()}
          />
        )}
      </View>
    </Modal>
  );
}

const UNCONFIRMED = "We couldn't confirm your order. Check your connection.";

function submissionOf(
  idempotencyKey: string,
  address: Address,
  cart: Cart,
): OrderSubmission {
  return {
    idempotencyKey,
    addressId: address.id,
    lines: cart.map((line) => ({
      productId: line.productId,
      priceType: line.price.type,
      amount: line.amount,
      rateCentavos: rateOf(line.price),
    })),
  };
}

const RETRY_DELAYS_MS = [1000, 3000];

async function submitSurely(
  client: CourierClient,
  submission: OrderSubmission,
): Promise<SubmitResult> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await submitOrder(client, submission);
    } catch (failure) {
      if (!isOutcomeUnknown(failure)) throw failure;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return submitOrder(client, submission);
}

function useCatalogRefresh(
  client: CourierClient,
  onChange: CartChange,
): { products: readonly Product[] | null; refreshFailed: boolean } {
  const [products, setProducts] = useState<readonly Product[] | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);

  const apply = useEffectEvent((live: readonly Product[]) => {
    setProducts(live);
    onChange((current) => refreshCart(current, live).cart);
  });

  useEffect(() => {
    let open = true;
    fetchCatalog(client)
      .then(({ products: live }) => {
        if (open) apply(live);
      })
      .catch(() => {
        if (open) setRefreshFailed(true);
      });
    return () => {
      open = false;
    };
  }, [client]);

  return { products, refreshFailed };
}

function RefreshFailed() {
  return (
    <Text style={styles.note}>
      Couldn't check today's prices. They will be checked when you place the order.
    </Text>
  );
}

function DeliverTo({
  addresses,
  chosen,
  locked,
  onChoose,
}: {
  addresses: Loaded<Address[]>;
  chosen: Address | null;
  locked: boolean;
  onChoose: (id: string) => void;
}) {
  if (addresses.state === "loading") return null;
  if (addresses.state === "error") {
    return <Text style={styles.note}>{addresses.message}</Text>;
  }
  return (
    <AddressPicker
      addresses={addresses.value}
      chosen={chosen?.id ?? null}
      locked={locked}
      onChoose={onChoose}
    />
  );
}

function Footer({
  cart,
  settings,
  error,
  placing,
  retrying,
  canPlace,
  onPlace,
}: {
  cart: Cart;
  settings: Loaded<ShopSettings>;
  error: string | undefined;
  placing: boolean;
  retrying: boolean;
  canPlace: boolean;
  onPlace: () => void;
}) {
  const disabled = placing || !canPlace || settings.state !== "ready";
  return (
    <View style={styles.footer}>
      {settings.state === "error" && <Text style={styles.note}>{settings.message}</Text>}
      {settings.state === "ready" && (
        <Totals cart={cart} feeCentavos={settings.value.deliveryFeeCentavos} />
      )}
      {error && <Text style={styles.error}>{error}</Text>}
      <Pressable
        style={[styles.place, disabled && styles.placeBusy]}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPlace}
      >
        <Text style={styles.placeLabel}>
          {placing ? "Placing your order…" : retrying ? "Try again" : "Place order"}
        </Text>
      </Pressable>
    </View>
  );
}

function deliverTo(addresses: readonly Address[], chosen: string | null): Address | null {
  return (
    addresses.find((address) => address.id === chosen) ??
    addresses.find((address) => address.isDefault) ??
    addresses[0] ??
    null
  );
}

function lineFlags(
  cart: Cart,
  products: readonly Product[] | null,
  refused: readonly SubmitFailure[],
): LineFlags {
  return {
    ...(products ? refreshCart(cart, products).flags : {}),
    ...refusalFlags(cart, refused),
  };
}

function AddressPicker({
  addresses,
  chosen,
  locked,
  onChoose,
}: {
  addresses: readonly Address[];
  chosen: string | null;
  locked: boolean;
  onChoose: (id: string) => void;
}) {
  return (
    <View style={styles.addresses} accessibilityRole="radiogroup">
      <Text style={styles.section}>Deliver to</Text>
      {addresses.map((address) => {
        const checked = address.id === chosen;
        const written = addressLines(address);
        const lines = [written.writtenAddress, written.unit].filter(
          (line): line is string => line !== null,
        );
        return (
          <Pressable
            key={address.id}
            style={[
              styles.address,
              checked && styles.addressChosen,
              locked && styles.locked,
            ]}
            accessibilityRole="radio"
            accessibilityState={{ checked, disabled: locked }}
            disabled={locked}
            accessibilityLabel={[address.label, ...lines].join(", ")}
            onPress={() => onChoose(address.id)}
          >
            <Text style={styles.name}>{address.label}</Text>
            {lines.map((line) => (
              <Text key={line} style={styles.note}>
                {line}
              </Text>
            ))}
          </Pressable>
        );
      })}
    </View>
  );
}

function Totals({ cart, feeCentavos }: { cart: Cart; feeCentavos: number }) {
  const goods = cartTotal(cart);
  const peso = goods.estimated ? estimatedPeso : formatPeso;
  const rows: [string, string][] = [
    ["Items", peso(goods.centavos)],
    ["Delivery fee", formatPeso(feeCentavos)],
    ["Total", peso(goods.centavos + feeCentavos)],
  ];
  return (
    <View style={styles.totals}>
      {rows.map(([label, amount]) => (
        <View
          key={label}
          style={styles.totalRow}
          accessible
          accessibilityLabel={`${label}, ${amount}`}
        >
          <Text style={label === "Total" ? styles.totalLabel : styles.note}>{label}</Text>
          <Text style={label === "Total" ? styles.total : styles.note}>{amount}</Text>
        </View>
      ))}
    </View>
  );
}

function Line({
  line,
  flag,
  locked,
  onAmount,
  onRemove,
}: {
  line: CartLine;
  flag: LineFlag | undefined;
  locked: boolean;
  onAmount: (amount: number) => void;
  onRemove: () => void;
}) {
  return (
    <View style={styles.line}>
      <View style={styles.lineHead}>
        <Text style={styles.name}>{line.name}</Text>
        <Text style={styles.lineTotal}>{lineTotalLabel(line)}</Text>
      </View>
      <Text style={styles.note}>{amountLabel(line)}</Text>
      {flag && <Text style={styles.flag}>{flagLabel(line, flag)}</Text>}
      <AmountPicker
        price={line.price}
        amount={line.amount}
        locked={locked}
        onChange={onAmount}
      />
      <Pressable
        style={[styles.remove, locked && styles.locked]}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${line.name}`}
        accessibilityState={{ disabled: locked }}
        disabled={locked}
        onPress={onRemove}
      >
        <Text style={styles.removeLabel}>Remove</Text>
      </Pressable>
    </View>
  );
}

function flagLabel(line: CartLine, flag: LineFlag): string {
  if (flag.kind === "unavailable") return "Sold out";
  const now =
    line.price.type === "per_unit"
      ? { ...line.price, unitPriceCentavos: flag.rateCentavos }
      : { ...line.price, pricePerKgCentavos: flag.rateCentavos };
  return `Now ${shelfPrice(now)} (was ${shelfPrice(line.price)})`;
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
  banner: {
    padding: 12,
    backgroundColor: "#fdecea",
    color: "#8a1c12",
    fontWeight: "600",
  },
  lines: { padding: 16, gap: 20 },
  line: { gap: 10 },
  lineHead: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  name: { fontSize: 16, fontWeight: "600", flexShrink: 1 },
  lineTotal: { fontSize: 16, fontWeight: "700" },
  note: { fontSize: 13, color: "#5f6670" },
  flag: { fontSize: 13, color: "#b4441c", fontWeight: "600" },
  remove: { alignSelf: "flex-start", paddingVertical: 6 },
  removeLabel: { fontSize: 14, color: "#b00020", fontWeight: "600" },
  addresses: { gap: 8, paddingTop: 8 },
  section: { fontSize: 15, fontWeight: "700" },
  address: {
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e2e5e9",
    gap: 2,
  },
  addressChosen: { borderColor: "#1f5fbf", borderWidth: 2 },
  locked: { opacity: 0.4 },
  footer: { padding: 16, gap: 12, borderTopWidth: 1, borderTopColor: "#e2e5e9" },
  totals: { gap: 4 },
  totalRow: { flexDirection: "row", justifyContent: "space-between" },
  totalLabel: { fontSize: 16, fontWeight: "600" },
  total: { fontSize: 18, fontWeight: "700" },
  error: { fontSize: 13, color: "#b00020" },
  place: {
    backgroundColor: "#1f5fbf",
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
  },
  placeBusy: { opacity: 0.5 },
  placeLabel: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
});
