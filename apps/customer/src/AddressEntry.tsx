import {
  type Address,
  type CourierClient,
  fetchShopSettings,
  isAccountRefusal,
  saveAddress,
} from "@courier/api-client";
import { SHOP_PIN } from "@courier/config";
import type { ShopSettings } from "@courier/domain";
import { type Dispatch, useEffect, useEffectEvent, useReducer } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  type AddressEntryEvent,
  backLeaves,
  canContinue,
  canSave,
  canSearch,
  detailsProblems,
  type AddressEntry as Entry,
  reduce,
  startAdding,
  startEditing,
} from "./address-entry";
import { NO_STREET_ADDRESS } from "./address-lines";
import { customerMessage } from "./customer-message";
import { checkDeliveryArea, deliveryAreaLine } from "./delivery-area";
import { formStyles, Link, Submit } from "./form";
import type { Mapbox, MapSetup } from "./mapbox";
import { PinMap } from "./PinMap";
import { useLoaded } from "./use-loaded";

export type EntryStart =
  | { readonly kind: "adding" }
  | { readonly kind: "editing"; readonly address: Address };

interface AddressEntryProps {
  readonly client: CourierClient;
  readonly maps: MapSetup;
  readonly start: EntryStart;
  readonly onSaved: (addresses: Address[]) => void;
  readonly onClose: () => void;
}

export function AddressEntry({
  client,
  maps,
  start,
  onSaved,
  onClose,
}: AddressEntryProps) {
  if (maps.kind === "unconfigured") {
    return (
      <View style={formStyles.screen}>
        <Text style={formStyles.notice}>
          EXPO_PUBLIC_MAPBOX_TOKEN is not set, so the map is not configured.
        </Text>
        <Link label="Back" onPress={onClose} />
      </View>
    );
  }
  return (
    <WithShopSettings
      client={client}
      mapbox={maps.mapbox}
      start={start}
      onSaved={onSaved}
      onClose={onClose}
    />
  );
}

function WithShopSettings({
  client,
  mapbox,
  start,
  onSaved,
  onClose,
}: Omit<AddressEntryProps, "maps"> & { readonly mapbox: Mapbox }) {
  const [settings, , reload] = useLoaded(client, fetchShopSettings);

  if (settings.state === "loading") {
    return <Text style={styles.padded}>Loading…</Text>;
  }
  if (settings.state === "error") {
    return (
      <View style={formStyles.screen}>
        <Text style={formStyles.notice}>{settings.message}</Text>
        <Link label="Try again" onPress={reload} />
        <Link label="Back" onPress={onClose} />
      </View>
    );
  }
  return (
    <Flow
      client={client}
      mapbox={mapbox}
      settings={settings.value}
      start={start}
      onSaved={onSaved}
      onClose={onClose}
    />
  );
}

function Flow({
  client,
  mapbox,
  settings,
  start,
  onSaved,
  onClose,
}: Omit<AddressEntryProps, "maps"> & {
  readonly mapbox: Mapbox;
  readonly settings: ShopSettings;
}) {
  const [state, dispatch] = useReducer(reduce, start, (begin: EntryStart) =>
    begin.kind === "editing" ? startEditing(begin.address) : startAdding(),
  );
  useRequests(state, dispatch, {
    client,
    mapbox,
    radiusMeters: settings.deliveryRadiusMeters,
    onSaved,
  });

  const back = () => (backLeaves(state) ? onClose() : dispatch({ type: "back" }));
  const { step } = state;

  return (
    <ScrollView
      contentContainerStyle={formStyles.screen}
      keyboardShouldPersistTaps="handled"
    >
      {step.name === "search" ? (
        <SearchStep state={state} step={step} dispatch={dispatch} />
      ) : step.name === "pin" ? (
        <PinStep state={state} step={step} dispatch={dispatch} />
      ) : (
        <DetailsStep state={state} step={step} dispatch={dispatch} />
      )}
      <Link label="Back" onPress={back} />
    </ScrollView>
  );
}

type StepOf<Name extends Entry["step"]["name"]> = Extract<
  Entry["step"],
  { readonly name: Name }
>;

interface StepProps<Name extends Entry["step"]["name"]> {
  readonly state: Entry;
  readonly step: StepOf<Name>;
  readonly dispatch: Dispatch<AddressEntryEvent>;
}

function SearchStep({ state, step, dispatch }: StepProps<"search">) {
  const { results } = step;
  return (
    <>
      <Text style={formStyles.heading}>Find your address</Text>
      <TextInput
        style={formStyles.input}
        value={step.query}
        onChangeText={(query) => dispatch({ type: "queryChanged", query })}
        onSubmitEditing={() => dispatch({ type: "searchPressed" })}
        accessibilityLabel="Search for your address"
        placeholder="Street, building or barangay"
        returnKeyType="search"
      />
      <Submit
        label="Search"
        busy={results.kind === "searching"}
        disabled={!canSearch(state)}
        onPress={() => dispatch({ type: "searchPressed" })}
      />
      {results.kind === "failed" ? (
        <Text style={formStyles.error} accessibilityRole="alert">
          Couldn't search. Try again.
        </Text>
      ) : results.kind === "found" && results.matches.length === 0 ? (
        <Text style={formStyles.hint}>
          No addresses found. Try other words, or drop a pin.
        </Text>
      ) : results.kind === "found" ? (
        results.matches.map((match) => (
          <Pressable
            key={match.formattedAddress}
            accessibilityRole="button"
            onPress={() => dispatch({ type: "resultChosen", match })}
            style={styles.result}
          >
            <Text>{match.formattedAddress}</Text>
          </Pressable>
        ))
      ) : null}
      <Link
        label="Drop a pin instead"
        onPress={() => dispatch({ type: "searchSkipped" })}
      />
    </>
  );
}

function PinStep({ state, step, dispatch }: StepProps<"pin">) {
  const { placement } = step;
  return (
    <>
      <Text style={formStyles.heading}>Place the pin</Text>
      <Text style={formStyles.hint}>Tap the map where the driver should stop.</Text>
      <View style={styles.map}>
        <PinMap
          pin={placement.kind === "placed" ? placement.at : null}
          onPlace={(at) => dispatch({ type: "pinPlaced", at })}
        />
      </View>
      {placement.kind === "placed" ? (
        <Text
          style={placement.check.kind === "inside" ? formStyles.hint : formStyles.error}
          accessibilityLiveRegion="polite"
        >
          {placement.check.kind === "checking"
            ? "Checking the delivery area…"
            : deliveryAreaLine(placement.check)}
        </Text>
      ) : null}
      {placement.kind === "placed" && placement.check.kind === "unavailable" ? (
        <Link label="Retry" onPress={() => dispatch({ type: "checkRetried" })} />
      ) : null}
      <Submit
        label="Continue"
        busy={false}
        disabled={!canContinue(state)}
        onPress={() => dispatch({ type: "continued" })}
      />
    </>
  );
}

function DetailsStep({ state, step, dispatch }: StepProps<"details">) {
  const { lookup, save } = step;
  const { fields } = state;
  const problems = save.kind === "invalid" ? detailsProblems(state) : {};

  return (
    <>
      <Text style={formStyles.heading}>Address details</Text>
      {lookup.kind === "looking" ? (
        <Text style={formStyles.hint}>Finding the street address…</Text>
      ) : lookup.kind === "failed" ? (
        <>
          <Text style={formStyles.error}>Couldn't look up the street address.</Text>
          <Link label="Retry" onPress={() => dispatch({ type: "lookupRetried" })} />
        </>
      ) : (
        <Text>
          {lookup.address.kind === "street" ? lookup.address.text : NO_STREET_ADDRESS}
        </Text>
      )}
      <Field
        label="Label"
        placeholder="Home, Office, Lola's house"
        value={fields.label}
        error={problems.label}
        onChange={(label) => dispatch({ type: "labelChanged", label })}
      />
      <Field
        label="Unit, floor or building"
        value={fields.unit}
        onChange={(unit) => dispatch({ type: "unitChanged", unit })}
      />
      <Field
        label="Landmark note"
        placeholder="Green gate beside the sari-sari store"
        value={fields.landmark}
        onChange={(landmark) => dispatch({ type: "landmarkChanged", landmark })}
      />
      <Text>Who should the driver call on arrival?</Text>
      <View style={styles.choices} accessibilityRole="radiogroup">
        <Choice
          label="Call me"
          checked={fields.contact.kind === "customer"}
          onPress={() => dispatch({ type: "contactChosen", kind: "customer" })}
        />
        <Choice
          label="Someone else"
          checked={fields.contact.kind === "someone"}
          onPress={() => dispatch({ type: "contactChosen", kind: "someone" })}
        />
      </View>
      {fields.contact.kind === "someone" ? (
        <>
          <Field
            label="Arrival contact name"
            value={fields.contact.name}
            error={problems.contactName}
            onChange={(name) => dispatch({ type: "contactNameChanged", name })}
          />
          <Field
            label="Arrival contact phone"
            placeholder="0917 123 4567 or (02) 8123 4567"
            keyboardType="phone-pad"
            value={fields.contact.phone}
            error={problems.contactPhone}
            onChange={(phone) => dispatch({ type: "contactPhoneChanged", phone })}
          />
        </>
      ) : null}
      {save.kind === "failed" ? (
        <Text style={formStyles.error} accessibilityRole="alert">
          {save.message}
        </Text>
      ) : null}
      <Submit
        label="Save address"
        busy={save.kind === "saving"}
        disabled={!canSave(state)}
        onPress={() => dispatch({ type: "savePressed" })}
      />
    </>
  );
}

function Field({
  label,
  value,
  onChange,
  error,
  placeholder,
  keyboardType,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  placeholder?: string;
  keyboardType?: "phone-pad";
}) {
  return (
    <View style={formStyles.field}>
      <Text>{label}</Text>
      <TextInput
        style={formStyles.input}
        value={value}
        onChangeText={onChange}
        accessibilityLabel={label}
        placeholder={placeholder}
        keyboardType={keyboardType}
      />
      {error ? (
        <Text style={formStyles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function Choice({
  label,
  checked,
  onPress,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked }}
      onPress={onPress}
      style={[styles.choice, checked && styles.chosen]}
    >
      <Text style={checked ? styles.chosenText : undefined}>{label}</Text>
    </Pressable>
  );
}

function useRequests(
  state: Entry,
  dispatch: Dispatch<AddressEntryEvent>,
  {
    client,
    mapbox,
    radiusMeters,
    onSaved,
  }: {
    client: CourierClient;
    mapbox: Mapbox;
    radiusMeters: number;
    onSaved: (addresses: Address[]) => void;
  },
) {
  const { step } = state;

  const searching =
    step.name === "search" && step.results.kind === "searching"
      ? step.results.query
      : null;
  useEffect(() => {
    if (searching === null) return;
    mapbox.searchAddresses(searching, SHOP_PIN).then(
      (matches) => dispatch({ type: "searchAnswered", query: searching, matches }),
      () => dispatch({ type: "searchFailed", query: searching }),
    );
  }, [searching, mapbox, dispatch]);

  const checking =
    step.name === "pin" &&
    step.placement.kind === "placed" &&
    step.placement.check.kind === "checking"
      ? { pin: step.placement.at, placement: step.placement.check.placement }
      : null;
  const checkingPlacement = checking?.placement;
  const checkingPin = checking?.pin;
  useEffect(() => {
    if (checkingPlacement === undefined || checkingPin === undefined) return;
    void checkDeliveryArea({
      pin: checkingPin,
      radiusMeters,
      roadDistance: mapbox.roadDistance,
    }).then((answer) =>
      dispatch({ type: "checkAnswered", placement: checkingPlacement, answer }),
    );
  }, [checkingPlacement, checkingPin, radiusMeters, mapbox, dispatch]);

  const looking = step.name === "details" && step.lookup.kind === "looking" ? step : null;
  useEffect(() => {
    if (looking === null) return;
    const { pin } = looking;
    mapbox.reverseGeocode(pin).then(
      (text) =>
        dispatch({
          type: "lookupAnswered",
          pin,
          address: text === null ? { kind: "none" } : { kind: "street", text },
        }),
      () => dispatch({ type: "lookupFailed", pin }),
    );
  }, [looking, mapbox, dispatch]);

  const saved = useEffectEvent(onSaved);
  const saving =
    step.name === "details" && step.save.kind === "saving" ? step.save : null;
  useEffect(() => {
    if (saving === null) return;
    saveAddress(client, saving.draft).then(saved, (failure: unknown) => {
      if (isAccountRefusal(failure)) return;
      dispatch({ type: "saveFailed", message: customerMessage(failure) });
    });
  }, [saving, client, dispatch]);
}

const styles = StyleSheet.create({
  padded: { padding: 16 },
  map: { height: 360, borderRadius: 8, overflow: "hidden" },
  result: {
    borderWidth: 1,
    borderColor: "#c8ccd2",
    borderRadius: 8,
    padding: 12,
  },
  choices: { flexDirection: "row", gap: 8 },
  choice: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#c8ccd2",
    borderRadius: 8,
    padding: 12,
    alignItems: "center",
  },
  chosen: { borderColor: "#1f5fbf", backgroundColor: "#e8f0fc" },
  chosenText: { color: "#1f5fbf", fontWeight: "600" },
});
