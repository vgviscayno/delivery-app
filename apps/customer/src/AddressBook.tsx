import {
  type Address,
  type CourierClient,
  deleteAddress,
  fetchAddresses,
  setDefaultAddress,
} from "@courier/api-client";
import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { addressLines } from "./address-lines";
import { customerMessage } from "./customer-message";
import { formStyles } from "./form";

type BookState =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly addresses: readonly Address[] }
  | { readonly state: "error"; readonly message: string };

export function AddressBook({ client }: { client: CourierClient }) {
  const [book, setBook] = useState<BookState>({ state: "loading" });
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string>();

  useEffect(() => {
    let live = true;
    void fetchAddresses(client)
      .then((addresses): BookState => ({ state: "ready", addresses }))
      .catch((error): BookState => ({ state: "error", message: customerMessage(error) }))
      .then((next) => {
        if (live) setBook(next);
      });
    return () => {
      live = false;
    };
  }, [client]);

  const change = async (attempt: () => Promise<Address[]>) => {
    setNotice(undefined);
    setPending(true);
    try {
      setBook({ state: "ready", addresses: await attempt() });
    } catch (failure) {
      setNotice(customerMessage(failure));
      const addresses = await fetchAddresses(client).catch(() => null);
      if (addresses) setBook({ state: "ready", addresses });
    } finally {
      setPending(false);
    }
  };

  const confirmDelete = (address: Address) =>
    Alert.alert(`Delete ${address.label}?`, "Orders already placed keep their address.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => void change(() => deleteAddress(client, address.id)),
      },
    ]);

  return (
    <View style={styles.book}>
      <Text style={formStyles.heading}>Addresses</Text>
      {book.state === "loading" ? (
        <Text style={formStyles.hint}>Loading your Addresses…</Text>
      ) : book.state === "error" ? (
        <Text style={formStyles.notice}>{book.message}</Text>
      ) : book.addresses.length === 0 ? (
        <Text style={formStyles.hint}>No saved Addresses yet.</Text>
      ) : (
        book.addresses.map((address) => (
          <AddressCard
            key={address.id}
            address={address}
            busy={pending}
            onMakeDefault={() => void change(() => setDefaultAddress(client, address.id))}
            onDelete={() => confirmDelete(address)}
          />
        ))
      )}
      {notice ? (
        <Text style={formStyles.error} accessibilityRole="alert">
          {notice}
        </Text>
      ) : null}
    </View>
  );
}

function AddressCard({
  address,
  busy,
  onMakeDefault,
  onDelete,
}: {
  address: Address;
  busy: boolean;
  onMakeDefault: () => void;
  onDelete: () => void;
}) {
  const lines = addressLines(address);

  return (
    <View style={styles.card}>
      <View style={formStyles.labelRow}>
        <Text style={styles.label}>{lines.label}</Text>
        {address.isDefault ? <Text style={styles.badge}>Default</Text> : null}
      </View>
      <Text>{lines.writtenAddress}</Text>
      {lines.unit ? <Text>{lines.unit}</Text> : null}
      <Text style={formStyles.hint}>{lines.arrivalContact}</Text>
      <View style={styles.actions}>
        {address.isDefault ? null : (
          <Action
            label="Make default"
            hint={`Make ${lines.label} the default`}
            disabled={busy}
            onPress={onMakeDefault}
          />
        )}
        <Action
          label="Delete"
          hint={`Delete ${lines.label}`}
          disabled={busy}
          onPress={onDelete}
        />
      </View>
    </View>
  );
}

function Action({
  label,
  hint,
  disabled,
  onPress,
}: {
  label: string;
  hint: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[formStyles.link, disabled && formStyles.disabled]}
    >
      <Text style={formStyles.linkText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  book: { gap: 12 },
  card: {
    borderWidth: 1,
    borderColor: "#c8ccd2",
    borderRadius: 8,
    padding: 12,
    gap: 4,
  },
  label: { fontSize: 16, fontWeight: "600" },
  badge: {
    color: "#1f5fbf",
    borderWidth: 1,
    borderColor: "#1f5fbf",
    borderRadius: 4,
    paddingHorizontal: 6,
    fontSize: 12,
  },
  actions: { flexDirection: "row", gap: 16 },
});
