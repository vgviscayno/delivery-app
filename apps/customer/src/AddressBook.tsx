import {
  type Address,
  type CourierClient,
  deleteAddress,
  fetchAddresses,
  isAccountRefusal,
  setDefaultAddress,
} from "@courier/api-client";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { addressLines } from "./address-lines";
import { customerMessage } from "./customer-message";
import { formStyles } from "./form";
import { useLoaded } from "./use-loaded";

export function AddressBook({ client }: { client: CourierClient }) {
  const [addresses, setAddresses, reload] = useLoaded(client, fetchAddresses);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string>();

  const change = async (attempt: () => Promise<Address[]>) => {
    setNotice(undefined);
    setPending(true);
    try {
      setAddresses(await attempt());
    } catch (failure) {
      if (isAccountRefusal(failure)) return;
      setNotice(customerMessage(failure));
      const reread = await fetchAddresses(client).catch(() => null);
      if (reread) setAddresses(reread);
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
      {addresses.state === "loading" ? (
        <Text style={formStyles.hint}>Loading your Addresses…</Text>
      ) : addresses.state === "error" ? (
        <>
          <Text style={formStyles.notice}>{addresses.message}</Text>
          <Action label="Try again" disabled={false} onPress={reload} />
        </>
      ) : addresses.value.length === 0 ? (
        <Text style={formStyles.hint}>No saved Addresses yet.</Text>
      ) : (
        addresses.value.map((address) => (
          <AddressCard
            key={address.id}
            address={address}
            pending={pending}
            onMakeDefault={() => void change(() => setDefaultAddress(client, address.id))}
            onDelete={() => confirmDelete(address)}
          />
        ))
      )}
      {notice ? (
        <Text style={formStyles.error} accessible accessibilityRole="alert">
          {notice}
        </Text>
      ) : null}
    </View>
  );
}

function AddressCard({
  address,
  pending,
  onMakeDefault,
  onDelete,
}: {
  address: Address;
  pending: boolean;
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
            accessibilityLabel={`Make ${lines.label} the default`}
            disabled={pending}
            onPress={onMakeDefault}
          />
        )}
        <Action
          label="Delete"
          accessibilityLabel={`Delete ${lines.label}`}
          disabled={pending}
          onPress={onDelete}
        />
      </View>
    </View>
  );
}

function Action({
  label,
  accessibilityLabel = label,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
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
