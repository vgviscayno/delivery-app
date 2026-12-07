import type { Address, AddressDraft } from "@courier/api-client";
import type { LatLng } from "@courier/config";
import {
  formatPhilippinePhone,
  PHILIPPINE_PHONE_HINT,
  parsePhilippinePhone,
} from "@courier/domain";
import type { DeliveryAreaAnswer } from "./delivery-area";
import type { AddressMatch } from "./mapbox";

type StreetAddress =
  | { readonly kind: "street"; readonly text: string }
  | { readonly kind: "none" };

type KnownAddress =
  | { readonly kind: "unknown" }
  | { readonly kind: "known"; readonly pin: LatLng; readonly address: StreetAddress };

type SearchResults =
  | { readonly kind: "idle" }
  | { readonly kind: "searching"; readonly query: string }
  | { readonly kind: "found"; readonly matches: readonly AddressMatch[] }
  | { readonly kind: "failed" };

type Check = { readonly kind: "checking"; readonly id: number } | DeliveryAreaAnswer;

export type Placement =
  | { readonly kind: "none" }
  | { readonly kind: "placed"; readonly at: LatLng; readonly check: Check };

type Lookup =
  | { readonly kind: "looking" }
  | { readonly kind: "found"; readonly address: StreetAddress }
  | { readonly kind: "failed" };

type ContactField =
  | { readonly kind: "customer" }
  | { readonly kind: "someone"; readonly name: string; readonly phone: string };

interface Fields {
  readonly label: string;
  readonly unit: string;
  readonly landmark: string;
  readonly contact: ContactField;
}

type Target = { readonly kind: "new" } | { readonly kind: "saved"; readonly id: string };

type Save =
  | { readonly kind: "idle" }
  | { readonly kind: "invalid" }
  | { readonly kind: "saving"; readonly draft: AddressDraft }
  | { readonly kind: "failed"; readonly message: string };

interface DetailsProblems {
  readonly label?: string;
  readonly contactName?: string;
  readonly contactPhone?: string;
}

type Step =
  | { readonly name: "search"; readonly query: string; readonly results: SearchResults }
  | { readonly name: "pin"; readonly placement: Placement }
  | {
      readonly name: "details";
      readonly pin: LatLng;
      readonly lookup: Lookup;
      readonly save: Save;
    };

type Details = Extract<Step, { readonly name: "details" }>;

const NO_SEARCH: Step = { name: "search", query: "", results: { kind: "idle" } };

export interface EntryState {
  readonly target: Target;
  readonly fields: Fields;
  readonly checks: number;
  readonly known: KnownAddress;
  readonly step: Step;
}

export type AddressEntryEvent =
  | { readonly type: "queryChanged"; readonly query: string }
  | { readonly type: "searchPressed" }
  | {
      readonly type: "searchAnswered";
      readonly query: string;
      readonly matches: readonly AddressMatch[];
    }
  | { readonly type: "searchFailed"; readonly query: string }
  | { readonly type: "resultChosen"; readonly match: AddressMatch }
  | { readonly type: "searchSkipped" }
  | { readonly type: "pinPlaced"; readonly at: LatLng }
  | {
      readonly type: "checkAnswered";
      readonly id: number;
      readonly answer: DeliveryAreaAnswer;
    }
  | { readonly type: "checkRetried" }
  | { readonly type: "continued" }
  | {
      readonly type: "lookupAnswered";
      readonly pin: LatLng;
      readonly address: StreetAddress;
    }
  | { readonly type: "lookupFailed"; readonly pin: LatLng }
  | { readonly type: "lookupRetried" }
  | { readonly type: "back" }
  | { readonly type: "labelChanged"; readonly label: string }
  | { readonly type: "unitChanged"; readonly unit: string }
  | { readonly type: "landmarkChanged"; readonly landmark: string }
  | { readonly type: "contactChosen"; readonly kind: ContactField["kind"] }
  | { readonly type: "contactNameChanged"; readonly name: string }
  | { readonly type: "contactPhoneChanged"; readonly phone: string }
  | { readonly type: "savePressed" }
  | { readonly type: "saveFailed"; readonly message: string };

export function startAdding(): EntryState {
  return {
    target: { kind: "new" },
    fields: { label: "", unit: "", landmark: "", contact: { kind: "customer" } },
    checks: 0,
    known: { kind: "unknown" },
    step: NO_SEARCH,
  };
}

export function startEditing(address: Address): EntryState {
  const { arrivalContact } = address;
  return place(
    {
      target: { kind: "saved", id: address.id },
      fields: {
        label: address.label,
        unit: address.unit ?? "",
        landmark: address.landmark ?? "",
        contact:
          arrivalContact.kind === "someone"
            ? {
                kind: "someone",
                name: arrivalContact.name,
                phone: formatPhilippinePhone(arrivalContact.phone),
              }
            : { kind: "customer" },
      },
      checks: 0,
      known: {
        kind: "known",
        pin: address.pin,
        address:
          address.formattedAddress === null
            ? { kind: "none" }
            : { kind: "street", text: address.formattedAddress },
      },
      step: NO_SEARCH,
    },
    address.pin,
  );
}

export function backLeaves(state: EntryState): boolean {
  const { step, target } = state;
  return step.name === "search" || (step.name === "pin" && target.kind === "saved");
}

type SearchStep = Extract<Step, { readonly name: "search" }>;
type PinStep = Extract<Step, { readonly name: "pin" }>;

export function reduce(state: EntryState, event: AddressEntryEvent): EntryState {
  const { step } = state;
  switch (step.name) {
    case "search":
      return onSearch(state, step, event);
    case "pin":
      return onPin(state, step, event);
    case "details":
      return onDetails(state, step, event);
  }
}

function onSearch(
  state: EntryState,
  step: SearchStep,
  event: AddressEntryEvent,
): EntryState {
  switch (event.type) {
    case "queryChanged":
      return {
        ...state,
        step: { name: "search", query: event.query, results: { kind: "idle" } },
      };
    case "searchPressed":
      if (!canSearch(state)) return state;
      return {
        ...state,
        step: { ...step, results: { kind: "searching", query: step.query.trim() } },
      };
    case "searchAnswered":
    case "searchFailed": {
      const { results } = step;
      if (results.kind !== "searching" || results.query !== event.query) return state;
      return {
        ...state,
        step: {
          ...step,
          results:
            event.type === "searchAnswered"
              ? { kind: "found", matches: event.matches }
              : { kind: "failed" },
        },
      };
    }
    case "resultChosen": {
      const { pin, formattedAddress } = event.match;
      const known: KnownAddress = {
        kind: "known",
        pin,
        address: { kind: "street", text: formattedAddress },
      };
      return place({ ...state, known }, pin);
    }
    case "searchSkipped":
      return { ...state, step: { name: "pin", placement: { kind: "none" } } };
    default:
      return state;
  }
}

function onPin(state: EntryState, step: PinStep, event: AddressEntryEvent): EntryState {
  const { placement } = step;
  switch (event.type) {
    case "pinPlaced":
      return place(state, event.at);
    case "checkRetried":
      if (placement.kind !== "placed" || placement.check.kind !== "unavailable")
        return state;
      return place(state, placement.at);
    case "checkAnswered": {
      if (placement.kind !== "placed") return state;
      const { check } = placement;
      if (check.kind !== "checking" || check.id !== event.id) return state;
      return {
        ...state,
        step: { name: "pin", placement: { ...placement, check: event.answer } },
      };
    }
    case "continued":
      if (placement.kind !== "placed" || placement.check.kind !== "inside") return state;
      return arriveAtDetails(state, placement.at);
    case "back":
      if (backLeaves(state)) return state;
      return { ...state, step: NO_SEARCH };
    default:
      return state;
  }
}

function arriveAtDetails(state: EntryState, pin: LatLng): EntryState {
  const { known } = state;
  return {
    ...state,
    step: {
      name: "details",
      pin,
      save: { kind: "idle" },
      lookup:
        known.kind === "known" && samePin(known.pin, pin)
          ? { kind: "found", address: known.address }
          : { kind: "looking" },
    },
  };
}

function onDetails(
  state: EntryState,
  step: Details,
  event: AddressEntryEvent,
): EntryState {
  switch (event.type) {
    case "lookupAnswered":
      if (!isLookingAt(step, event.pin)) return state;
      return {
        ...state,
        known: { kind: "known", pin: event.pin, address: event.address },
        step: { ...step, lookup: { kind: "found", address: event.address } },
      };
    case "lookupFailed":
      if (!isLookingAt(step, event.pin)) return state;
      return { ...state, step: { ...step, lookup: { kind: "failed" } } };
    case "lookupRetried":
      if (step.lookup.kind !== "failed") return state;
      return { ...state, step: { ...step, lookup: { kind: "looking" } } };
    case "back":
      return {
        ...state,
        step: {
          name: "pin",
          placement: { kind: "placed", at: step.pin, check: { kind: "inside" } },
        },
      };
    case "savePressed":
      return pressSave(state, step);
    case "saveFailed":
      if (step.save.kind !== "saving") return state;
      return {
        ...state,
        step: { ...step, save: { kind: "failed", message: event.message } },
      };
    default:
      if (step.save.kind === "saving") return state;
      return withFields(state, editFields(state.fields, event));
  }
}

function withFields(state: EntryState, fields: Fields): EntryState {
  return fields === state.fields ? state : { ...state, fields };
}

function pressSave(state: EntryState, step: Details): EntryState {
  if (step.lookup.kind !== "found" || step.save.kind === "saving") return state;
  const save: Save =
    Object.keys(detailsProblems(state)).length > 0
      ? { kind: "invalid" }
      : { kind: "saving", draft: draftOf(state, step.pin, step.lookup.address) };
  return { ...state, step: { ...step, save } };
}

function editFields(fields: Fields, event: AddressEntryEvent): Fields {
  const { contact } = fields;
  switch (event.type) {
    case "labelChanged":
      return { ...fields, label: event.label };
    case "unitChanged":
      return { ...fields, unit: event.unit };
    case "landmarkChanged":
      return { ...fields, landmark: event.landmark };
    case "contactChosen":
      if (contact.kind === event.kind) return fields;
      return {
        ...fields,
        contact:
          event.kind === "someone"
            ? { kind: "someone", name: "", phone: "" }
            : { kind: "customer" },
      };
    case "contactNameChanged":
      if (contact.kind !== "someone") return fields;
      return { ...fields, contact: { ...contact, name: event.name } };
    case "contactPhoneChanged":
      if (contact.kind !== "someone") return fields;
      return { ...fields, contact: { ...contact, phone: event.phone } };
    default:
      return fields;
  }
}

export function detailsProblems(state: EntryState): DetailsProblems {
  const { label, contact } = state.fields;
  return {
    ...(label.trim() === "" && { label: "Enter a label, such as Home." }),
    ...(contact.kind === "someone" &&
      contact.name.trim() === "" && {
        contactName: "Enter who the driver should ask for.",
      }),
    ...(contact.kind === "someone" &&
      !parsePhilippinePhone(contact.phone) && { contactPhone: PHILIPPINE_PHONE_HINT }),
  };
}

export function canSave(state: EntryState): boolean {
  const { step } = state;
  return (
    step.name === "details" && step.lookup.kind === "found" && step.save.kind !== "saving"
  );
}

export function canSearch(state: EntryState): boolean {
  const { step } = state;
  return (
    step.name === "search" &&
    step.query.trim() !== "" &&
    step.results.kind !== "searching"
  );
}

export function canContinue(state: EntryState): boolean {
  const { step } = state;
  return (
    step.name === "pin" &&
    step.placement.kind === "placed" &&
    step.placement.check.kind === "inside"
  );
}

function place(state: EntryState, at: LatLng): EntryState {
  const id = state.checks + 1;
  return {
    ...state,
    checks: id,
    step: {
      name: "pin",
      placement: { kind: "placed", at, check: { kind: "checking", id } },
    },
  };
}

function isLookingAt(step: Details, pin: LatLng): boolean {
  return step.lookup.kind === "looking" && samePin(step.pin, pin);
}

function samePin(a: LatLng, b: LatLng): boolean {
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

function draftOf(state: EntryState, pin: LatLng, address: StreetAddress): AddressDraft {
  const { target, fields } = state;
  const { contact } = fields;
  return {
    id: target.kind === "saved" ? target.id : null,
    label: fields.label.trim(),
    pin,
    formattedAddress: address.kind === "street" ? address.text : null,
    unit: blankAsNull(fields.unit),
    landmark: blankAsNull(fields.landmark),
    arrivalContact:
      contact.kind === "someone"
        ? { kind: "someone", name: contact.name.trim(), phone: contact.phone }
        : { kind: "customer" },
  };
}

function blankAsNull(text: string): string | null {
  const trimmed = text.trim();
  return trimmed === "" ? null : trimmed;
}
