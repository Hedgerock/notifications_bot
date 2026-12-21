import { afterEach, expect, test } from "@jest/globals";

import {
    createQueueSelection,
    formatFetchedAt,
    QUEUE_SELECTION_KEY,
    readQueueSelection,
    saveQueueSelection,
} from "../../../public/scheduleState.js";
const create = () => {
    const selection = createQueueSelection();

    selection.reconcile(["1.1", "1.2", "2.1"]);

    return selection;
};

test("a fresh page selects all available queues", () => {
    const selection = create();

    expect(selection.count()).toBe(3);
    expect(selection.codes().every((code) => selection.has(code))).toBe(true);
});
test("a hidden queue can be added back without changing other queues", () => {
    const selection = create();

    selection.set("1.2", false);
    expect(selection.count()).toBe(2);
    expect(selection.has("1.1")).toBe(true);
    selection.set("1.2", true);
    expect(selection.count()).toBe(3);
});
test("a source update preserves selection and includes new queues", () => {
    const selection = create();

    selection.set("1.2", false);
    selection.reconcile(["1.1", "1.2", "3.1"]);
    expect(selection.has("1.2")).toBe(false);
    expect(selection.has("3.1")).toBe(true);
    expect(selection.has("2.1")).toBe(false);
});
test("a cleared selection stays empty across an unchanged source update", () => {
    const selection = create();

    selection.all(false);
    selection.reconcile(["1.1", "1.2", "2.1"]);
    expect(selection.count()).toBe(0);
    selection.all(true);
    expect(selection.count()).toBe(3);
});
test("snapshots cannot mutate selection and unknown codes are ignored", () => {
    const selection = create();

    selection.codes().push("9.9");
    selection.set("9.9", true);
    expect(selection.count()).toBe(3);
    selection.reconcile(["1.1", "1.1"]);
    expect(selection.codes()).toEqual(["1.1"]);
});
test("a new page starts with all queues even if the previous page selected none", () => {
    const old = create();

    old.all(false);
    expect(create().count()).toBe(3);
});

test("a saved subset survives reopening and newly available queues are selected", () => {
    const original = create();

    original.set("1.2", false);
    const restored = createQueueSelection(original.snapshot());

    restored.reconcile(["1.1", "1.2", "3.1"]);
    expect(restored.has("1.1")).toBe(true);
    expect(restored.has("1.2")).toBe(false);
    expect(restored.has("2.1")).toBe(false);
    expect(restored.has("3.1")).toBe(true);
});

test("an explicitly empty saved selection remains empty", () => {
    const original = create();

    original.all(false);
    const restored = createQueueSelection(original.snapshot());

    restored.reconcile(original.codes());
    expect(restored.count()).toBe(0);
    const snapshot = restored.snapshot();

    snapshot.known.push("9.9");
    snapshot.selected.push("1.1");
    expect(restored.codes()).not.toContain("9.9");
    expect(restored.count()).toBe(0);
});

test.each([
    null,
    {},
    [],
    { schemaVersion: 2, known: ["1.1"], selected: [] },
    { schemaVersion: 1, known: "1.1", selected: [] },
    { schemaVersion: 1, known: [null], selected: [] },
    { schemaVersion: 1, known: ["1.1"], selected: ["9.9"] },
])("invalid selection snapshots fall back to all queues: %j", (saved) => {
    const restored = createQueueSelection(saved);

    restored.reconcile(["1.1", "1.2"]);
    expect(restored.count()).toBe(2);
});

const originalStorage = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
);

afterEach(() => {
    if (originalStorage) {
        Object.defineProperty(globalThis, "localStorage", originalStorage);
    } else {
        delete globalThis.localStorage;
    }
});

function useStorage(storage) {
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: storage,
    });
}

test("persistent storage writes the versioned selection and reads it back", () => {
    const values = new Map();

    useStorage({
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
    });
    const selection = create();

    selection.all(false);
    saveQueueSelection(selection);
    expect(values.has(QUEUE_SELECTION_KEY)).toBe(true);
    expect(readQueueSelection()).toEqual(selection.snapshot());
});

test("malformed storage, read denial and quota errors keep the page usable", () => {
    useStorage({
        getItem: () => "not json",
        setItem: () => {
            throw new Error("Quota exceeded");
        },
    });
    expect(readQueueSelection()).toBeNull();
    expect(() => saveQueueSelection(create())).not.toThrow();
    useStorage({
        getItem: () => {
            throw new Error("Storage disabled");
        },
    });
    expect(readQueueSelection()).toBeNull();
});
test.each([
    ["2026-12-21T08:15:00.000Z", "Получен в 10:15"],
    ["2026-07-21T08:15:00.000Z", "Получен в 11:15"],
    [undefined, "Время получения не указано"],
    ["invalid", "Время получения не указано"],
])(
    "fetch times use Kyiv without inventing missing timestamps: %s",
    (value, expected) => {
        expect(formatFetchedAt(value)).toBe(expected);
    },
);
