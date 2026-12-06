import type { Address } from "@courier/api-client";
import { PHILIPPINE_PHONE_HINT } from "@courier/domain";
import { describe, expect, it } from "vitest";
import {
  type AddressEntry,
  backLeaves,
  canContinue,
  canSave,
  canSearch,
  detailsProblems,
  reduce,
  startAdding,
  startEditing,
} from "./address-entry";

const gate = { latitude: 14.5551, longitude: 121.0247 };
const corner = { latitude: 14.5562, longitude: 121.0251 };
const jupiter = { formattedAddress: "12 Jupiter St, Makati City", pin: gate };

function run(state: AddressEntry, ...events: Parameters<typeof reduce>[1][]) {
  return events.reduce(reduce, state);
}

describe("adding an Address", () => {
  it("goes back from the map to search", () => {
    const back = run(startAdding(), { type: "searchSkipped" }, { type: "back" });

    expect(back.step).toMatchObject({ name: "search" });
  });

  it("starts at search, and skipping it shows the map with no pin placed", () => {
    expect(startAdding().step.name).toBe("search");

    const skipped = run(startAdding(), { type: "searchSkipped" });
    expect(skipped.step).toEqual({ name: "pin", placement: { kind: "none" } });
    expect(canContinue(skipped)).toBe(false);
  });
});

describe("searching", () => {
  it("searches only once there is something to search for", () => {
    expect(canSearch(startAdding())).toBe(false);
    expect(canSearch(run(startAdding(), { type: "queryChanged", query: "  " }))).toBe(
      false,
    );
    expect(
      canSearch(run(startAdding(), { type: "queryChanged", query: "Jupiter" })),
    ).toBe(true);
  });

  it("asks for the typed query when Search is pressed, and shows what came back", () => {
    const searching = run(
      startAdding(),
      { type: "queryChanged", query: "12 Jupiter" },
      { type: "searchPressed" },
    );
    expect(searching.step).toMatchObject({
      name: "search",
      results: { kind: "searching", query: "12 Jupiter" },
    });
    expect(canSearch(searching)).toBe(false);

    const found = run(searching, {
      type: "searchAnswered",
      query: "12 Jupiter",
      matches: [jupiter],
    });
    expect(found.step).toMatchObject({ results: { kind: "found", matches: [jupiter] } });
  });

  it("ignores results for a query the customer has since changed", () => {
    const changed = run(
      startAdding(),
      { type: "queryChanged", query: "12 Jupiter" },
      { type: "searchPressed" },
      { type: "queryChanged", query: "8 Ortigas" },
      { type: "searchAnswered", query: "12 Jupiter", matches: [jupiter] },
    );

    expect(changed.step).toMatchObject({ query: "8 Ortigas", results: { kind: "idle" } });
  });

  it("says when the search failed, so it can be pressed again", () => {
    const failed = run(
      startAdding(),
      { type: "queryChanged", query: "12 Jupiter" },
      { type: "searchPressed" },
      { type: "searchFailed", query: "12 Jupiter" },
    );

    expect(failed.step).toMatchObject({ results: { kind: "failed" } });
    expect(canSearch(failed)).toBe(true);
  });

  it("places the pin where the chosen result is and checks the Delivery area there", () => {
    const chosen = run(
      startAdding(),
      { type: "queryChanged", query: "12 Jupiter" },
      { type: "searchPressed" },
      { type: "searchAnswered", query: "12 Jupiter", matches: [jupiter] },
      { type: "resultChosen", match: jupiter },
    );

    expect(chosen.step).toEqual({
      name: "pin",
      placement: { kind: "placed", at: gate, check: { kind: "checking", placement: 1 } },
    });
  });
});

describe("placing the pin", () => {
  const onMap = run(startAdding(), { type: "searchSkipped" });

  it("checks the Delivery area for each placement and holds Continue until it answers inside", () => {
    const placed = run(onMap, { type: "pinPlaced", at: gate });
    expect(placed.step).toMatchObject({
      name: "pin",
      placement: { kind: "placed", at: gate, check: { kind: "checking", placement: 1 } },
    });
    expect(canContinue(placed)).toBe(false);

    const inside = run(placed, {
      type: "checkAnswered",
      placement: 1,
      answer: { kind: "inside" },
    });
    expect(canContinue(inside)).toBe(true);
  });

  it("ignores the answer for a pin the customer has since moved", () => {
    const moved = run(
      onMap,
      { type: "pinPlaced", at: gate },
      { type: "pinPlaced", at: corner },
      { type: "checkAnswered", placement: 1, answer: { kind: "inside" } },
    );
    expect(moved.step).toMatchObject({
      placement: { at: corner, check: { kind: "checking", placement: 2 } },
    });
    expect(canContinue(moved)).toBe(false);

    const answered = run(moved, {
      type: "checkAnswered",
      placement: 2,
      answer: { kind: "outside", overByMeters: 1200 },
    });
    expect(answered.step).toMatchObject({
      placement: { check: { kind: "outside", overByMeters: 1200 } },
    });
  });

  it("blocks Continue outside the Delivery area or when the check failed", () => {
    const outside = run(
      onMap,
      { type: "pinPlaced", at: gate },
      {
        type: "checkAnswered",
        placement: 1,
        answer: { kind: "outside", overByMeters: 300 },
      },
    );
    const failed = run(
      onMap,
      { type: "pinPlaced", at: gate },
      { type: "checkAnswered", placement: 1, answer: { kind: "unavailable" } },
    );

    expect(canContinue(outside)).toBe(false);
    expect(canContinue(failed)).toBe(false);
  });

  it("retries a failed check as a new placement, so the old answer cannot land late", () => {
    const retried = run(
      onMap,
      { type: "pinPlaced", at: gate },
      { type: "checkAnswered", placement: 1, answer: { kind: "unavailable" } },
      { type: "checkRetried" },
      { type: "checkAnswered", placement: 1, answer: { kind: "inside" } },
    );

    expect(retried.step).toMatchObject({
      placement: { at: gate, check: { kind: "checking", placement: 2 } },
    });
  });
});

describe("arriving at details", () => {
  const searched = run(
    startAdding(),
    { type: "queryChanged", query: "12 Jupiter" },
    { type: "searchPressed" },
    { type: "searchAnswered", query: "12 Jupiter", matches: [jupiter] },
    { type: "resultChosen", match: jupiter },
  );
  const inside = {
    type: "checkAnswered",
    placement: 1,
    answer: { kind: "inside" },
  } as const;

  it("keeps the chosen result's address when the pin was confirmed unmoved, with no lookup", () => {
    const details = run(searched, inside, { type: "continued" });

    expect(details.step).toMatchObject({
      name: "details",
      pin: gate,
      lookup: {
        kind: "found",
        address: { kind: "street", text: "12 Jupiter St, Makati City" },
      },
    });
  });

  it("looks the address up once the pin has moved off the chosen result", () => {
    const details = run(
      searched,
      { type: "pinPlaced", at: corner },
      { type: "checkAnswered", placement: 2, answer: { kind: "inside" } },
      { type: "continued" },
    );
    expect(details.step).toMatchObject({
      name: "details",
      pin: corner,
      lookup: { kind: "looking" },
    });

    const found = run(details, {
      type: "lookupAnswered",
      pin: corner,
      address: { kind: "none" },
    });
    expect(found.step).toMatchObject({
      lookup: { kind: "found", address: { kind: "none" } },
    });
  });

  it("does not look up again after going back without moving the pin", () => {
    const again = run(
      searched,
      { type: "pinPlaced", at: corner },
      { type: "checkAnswered", placement: 2, answer: { kind: "inside" } },
      { type: "continued" },
      {
        type: "lookupAnswered",
        pin: corner,
        address: { kind: "street", text: "1 Mars St" },
      },
      { type: "back" },
    );
    expect(again.step).toEqual({
      name: "pin",
      placement: { kind: "placed", at: corner, check: { kind: "inside" } },
    });
    expect(canContinue(again)).toBe(true);

    expect(run(again, { type: "continued" }).step).toMatchObject({
      lookup: { kind: "found", address: { kind: "street", text: "1 Mars St" } },
    });
  });

  it("ignores a lookup for a pin that is no longer the one on details", () => {
    const details = run(
      searched,
      { type: "pinPlaced", at: corner },
      { type: "checkAnswered", placement: 2, answer: { kind: "inside" } },
      { type: "continued" },
      { type: "lookupAnswered", pin: gate, address: { kind: "none" } },
    );

    expect(details.step).toMatchObject({ lookup: { kind: "looking" } });
  });

  it("offers the lookup again when it failed", () => {
    const failed = run(
      searched,
      { type: "pinPlaced", at: corner },
      { type: "checkAnswered", placement: 2, answer: { kind: "inside" } },
      { type: "continued" },
      { type: "lookupFailed", pin: corner },
    );
    expect(failed.step).toMatchObject({ lookup: { kind: "failed" } });

    expect(run(failed, { type: "lookupRetried" }).step).toMatchObject({
      lookup: { kind: "looking" },
    });
  });

  it("cannot continue from a pin that is not inside the Delivery area", () => {
    expect(run(searched, { type: "continued" }).step.name).toBe("pin");
  });
});

describe("details", () => {
  const onDetails = run(
    startAdding(),
    { type: "searchSkipped" },
    { type: "pinPlaced", at: gate },
    { type: "checkAnswered", placement: 1, answer: { kind: "inside" } },
    { type: "continued" },
  );
  const found = run(onDetails, {
    type: "lookupAnswered",
    pin: gate,
    address: { kind: "street", text: "12 Jupiter St, Makati City" },
  });

  it("holds Save until the street address lookup has answered", () => {
    expect(canSave(onDetails)).toBe(false);
    expect(canSave(run(onDetails, { type: "lookupFailed", pin: gate }))).toBe(false);
    expect(canSave(found)).toBe(true);
  });

  it("needs a label, and a name and Philippine number when someone else takes the delivery", () => {
    expect(detailsProblems(found)).toEqual({ label: "Enter a label, such as Home." });

    const someone = run(
      found,
      { type: "labelChanged", label: "Office" },
      { type: "contactChosen", kind: "someone" },
      { type: "contactPhoneChanged", phone: "555 0100" },
    );
    expect(detailsProblems(someone)).toEqual({
      contactName: "Enter who the driver should ask for.",
      contactPhone: PHILIPPINE_PHONE_HINT,
    });

    const landline = run(
      someone,
      { type: "contactNameChanged", name: "Front desk" },
      { type: "contactPhoneChanged", phone: "(02) 8123 4567" },
    );
    expect(detailsProblems(landline)).toEqual({});
  });

  it("shows the problems instead of saving when Save is pressed too early", () => {
    const pressed = run(found, { type: "savePressed" });

    expect(pressed.step).toMatchObject({ save: { kind: "invalid" } });
  });

  it("saves what was entered, with the driver calling the customer unless someone is named", () => {
    const saving = run(
      found,
      { type: "labelChanged", label: " Home " },
      { type: "unitChanged", unit: "Unit 4B" },
      { type: "landmarkChanged", landmark: "  " },
      { type: "savePressed" },
    );

    expect(saving.step).toMatchObject({
      save: {
        kind: "saving",
        draft: {
          id: null,
          label: "Home",
          pin: gate,
          formattedAddress: "12 Jupiter St, Makati City",
          unit: "Unit 4B",
          landmark: null,
          arrivalContact: { kind: "customer" },
        },
      },
    });
    expect(canSave(saving)).toBe(false);
  });

  it("saves a pin with no street address, and the named Arrival contact", () => {
    const saving = run(
      onDetails,
      { type: "lookupAnswered", pin: gate, address: { kind: "none" } },
      { type: "labelChanged", label: "Office" },
      { type: "contactChosen", kind: "someone" },
      { type: "contactNameChanged", name: "Front desk" },
      { type: "contactPhoneChanged", phone: "(02) 8123 4567" },
      { type: "savePressed" },
    );

    expect(saving.step).toMatchObject({
      save: {
        kind: "saving",
        draft: {
          formattedAddress: null,
          arrivalContact: {
            kind: "someone",
            name: "Front desk",
            phone: "(02) 8123 4567",
          },
        },
      },
    });
  });

  it("says why saving failed and lets the customer press Save again", () => {
    const failed = run(
      found,
      { type: "labelChanged", label: "Home" },
      { type: "savePressed" },
      { type: "saveFailed", message: "Check your connection." },
    );

    expect(failed.step).toMatchObject({
      save: { kind: "failed", message: "Check your connection." },
    });
    expect(canSave(failed)).toBe(true);
  });
});

describe("editing an Address", () => {
  const office: Address = {
    id: "a0000000-0000-4000-8000-000000000002",
    label: "Office",
    pin: gate,
    formattedAddress: null,
    unit: "8F",
    landmark: "Lobby B",
    arrivalContact: { kind: "someone", name: "Front desk", phone: "+63281234567" },
    isDefault: false,
  };

  it("opens at the saved pin with its details filled in, and checks the Delivery area again", () => {
    const editing = startEditing(office);

    expect(editing.step).toEqual({
      name: "pin",
      placement: { kind: "placed", at: gate, check: { kind: "checking", placement: 1 } },
    });
    expect(editing.fields).toEqual({
      label: "Office",
      unit: "8F",
      landmark: "Lobby B",
      contact: { kind: "someone", name: "Front desk", phone: "(02) 8123 4567" },
    });
  });

  it("keeps the saved address without a lookup while the pin stays put, and saves over the same Address", () => {
    const saving = run(
      startEditing(office),
      { type: "checkAnswered", placement: 1, answer: { kind: "inside" } },
      { type: "continued" },
      { type: "contactPhoneChanged", phone: "0917 123 4567" },
      { type: "savePressed" },
    );

    expect(saving.step).toMatchObject({
      lookup: { kind: "found", address: { kind: "none" } },
      save: {
        kind: "saving",
        draft: {
          id: office.id,
          formattedAddress: null,
          arrivalContact: { kind: "someone", name: "Front desk", phone: "0917 123 4567" },
        },
      },
    });
  });

  it("leaves the flow on Back from its first step, whichever that was", () => {
    expect(backLeaves(startAdding())).toBe(true);
    expect(backLeaves(run(startAdding(), { type: "searchSkipped" }))).toBe(false);
    expect(backLeaves(startEditing(office))).toBe(true);
  });
});
