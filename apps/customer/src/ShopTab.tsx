import {
  type CourierClient,
  fetchCatalog,
  type OrderSubmission,
  productPhotoUrls,
} from "@courier/api-client";
import { type Product, shelfPrice } from "@courier/domain";
import { useState } from "react";
import {
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { CartButton } from "./CartButton";
import { CartScreen } from "./CartScreen";
import { amountInCart, type CartChange, putLine } from "./cart";
import type { SavedCart } from "./cart-store";
import { LogoMark } from "./LogoMark";
import type { MapSetup } from "./mapbox";
import { OrderScreen } from "./OrderScreen";
import { ProductSheet } from "./ProductSheet";
import { shopFront } from "./shop-front";
import { useLoaded } from "./use-loaded";

const readShelves = (client: CourierClient) => fetchCatalog(client).then(shopFront);

export function ShopTab({
  client,
  maps,
  saved,
  unconfirmed,
  onCartChange,
  onUnconfirmed,
  onPlaced,
}: {
  client: CourierClient;
  maps: MapSetup;
  saved: SavedCart | null;
  unconfirmed: OrderSubmission | null;
  onCartChange: CartChange;
  onUnconfirmed: (submission: OrderSubmission | null) => void;
  onPlaced: () => void;
}) {
  const [open, setOpen] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<string | null>(null);
  const cart = saved?.lines ?? null;

  return (
    <View style={styles.shop}>
      <CatalogGrid client={client} onOpen={setOpen} />
      {cart && <CartButton cart={cart} onOpen={() => setCartOpen(true)} />}
      {open && cart && (
        <ProductSheet
          product={open}
          inCart={amountInCart(cart, open.id)}
          locked={unconfirmed !== null}
          onPut={(amount) => onCartChange((current) => putLine(current, open, amount))}
          onClose={() => setOpen(null)}
        />
      )}
      {saved && cartOpen && (
        <CartScreen
          client={client}
          maps={maps}
          cart={saved.lines}
          idempotencyKey={saved.idempotencyKey}
          unconfirmed={unconfirmed}
          onUnconfirmed={onUnconfirmed}
          onChange={onCartChange}
          onPlaced={(orderId) => {
            onPlaced();
            setCartOpen(false);
            setPlacedOrder(orderId);
          }}
          onClose={() => setCartOpen(false)}
        />
      )}
      {placedOrder && (
        <OrderScreen
          client={client}
          orderId={placedOrder}
          onClose={() => setPlacedOrder(null)}
        />
      )}
    </View>
  );
}

function CatalogGrid({
  client,
  onOpen,
}: {
  client: CourierClient;
  onOpen: (product: Product) => void;
}) {
  const [view] = useLoaded(client, readShelves);
  const [categoryId, setCategoryId] = useState<string | null>(null);

  if (view.state === "loading")
    return <Text style={styles.detail}>Opening the shop…</Text>;
  if (view.state === "error") return <Text style={styles.detail}>{view.message}</Text>;
  if (view.value.length === 0) {
    return <Text style={styles.detail}>Nothing in the shop yet. Check back soon.</Text>;
  }

  const shelf = view.value.find((s) => s.category.id === categoryId) ?? view.value[0];
  if (!shelf) return null;

  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.strip}
        contentContainerStyle={styles.stripContent}
        accessibilityRole="tablist"
      >
        {view.value.map(({ category }) => {
          const selected = category.id === shelf.category.id;
          return (
            <Pressable
              key={category.id}
              style={[styles.category, selected && styles.categorySelected]}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setCategoryId(category.id)}
            >
              <Text
                style={[styles.categoryLabel, selected && styles.categoryLabelSelected]}
              >
                {category.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <FlatList
        key={shelf.category.id}
        data={shelf.products}
        keyExtractor={(product) => product.id}
        numColumns={2}
        contentContainerStyle={styles.grid}
        renderItem={({ item }) => (
          <ProductCard client={client} product={item} onOpen={() => onOpen(item)} />
        )}
      />
    </>
  );
}

function ProductCard({
  client,
  product,
  onOpen,
}: {
  client: CourierClient;
  product: Product;
  onOpen: () => void;
}) {
  const soldOut = !product.available;
  return (
    <View style={styles.cell}>
      <Pressable
        style={[styles.card, soldOut && styles.soldOutCard]}
        accessibilityRole="button"
        accessibilityState={{ disabled: soldOut }}
        accessibilityHint={soldOut ? "Sold out" : undefined}
        disabled={soldOut}
        onPress={onOpen}
      >
        {product.photoPath ? (
          <Image
            style={styles.photo}
            source={{ uri: productPhotoUrls(client, product.photoPath).thumb }}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <LogoMark />
        )}
        <View style={styles.meta}>
          <Text style={styles.name} numberOfLines={2}>
            {product.name}
          </Text>
          <View style={styles.priceRow}>
            <Text style={styles.price}>{shelfPrice(product.price)}</Text>
            {soldOut && <Text style={styles.soldOut}>Sold out</Text>}
          </View>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  shop: { flex: 1 },
  detail: { padding: 16 },
  strip: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: "#e2e5e9" },
  stripContent: { paddingHorizontal: 12, gap: 4 },
  category: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  categorySelected: { borderBottomColor: "#1f5fbf" },
  categoryLabel: { fontSize: 15, color: "#5f6670" },
  categoryLabelSelected: { color: "#1f5fbf", fontWeight: "600" },
  grid: { padding: 6, paddingBottom: 88 },
  cell: { width: "50%", padding: 6 },
  card: {
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e2e5e9",
  },
  soldOutCard: { opacity: 0.55 },
  photo: { width: "100%", aspectRatio: 1, backgroundColor: "#eef0f3" },
  meta: { padding: 10, gap: 4 },
  name: { fontSize: 14, fontWeight: "600", minHeight: 36 },
  priceRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  price: { fontSize: 14, color: "#2a2f36" },
  soldOut: {
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: "#b4441c",
    borderWidth: 1,
    borderColor: "#b4441c",
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
});
