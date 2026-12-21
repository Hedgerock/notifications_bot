import { afterAll, beforeEach, expect, jest, test } from "@jest/globals";

const statusEnv = {
    STATUS_ENABLE: "on",
    STATUS_PROBABLY: "maybe",
    STATUS_OFF: "off",
    STATUS_SURE_OFF: "extra",
    STATUS_POSSIBLE_OUTAGE: undefined,
};
const originalEnv = Object.fromEntries(
    Object.keys(statusEnv).map((key) => [key, process.env[key]]),
);
let read, build, groups, generate;

beforeEach(async () => {
    jest.resetModules();

    for (const [key, value] of Object.entries(statusEnv)) {
        if (value === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = value;
        }
    }

    ({ readQueueInterval: read } =
        await import("../../../utils/readQueueInterval.js"));
    ({ buildCell: build } =
        await import("../../../utils/htmlUtils/buildCell.js"));
    ({ findIndexesOfCurrentQueues: groups } =
        await import("../../../utils/findIndexesOfCurrentQueues.js"));
    ({ generateQueueContent: generate } =
        await import("../../../utils/generateQueueContent.js"));
});
afterAll(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
        if (value === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = value;
        }
    }
});

const row = (time, className) => ({
    time,
    values: [{ content: "2.1", className }],
});

test.each([
    "text-muted item-possible-outage",
    "item-possible-outage text-muted",
    "  text-muted\titem-possible-outage  selected ",
    "item-possible-outage",
])("possible outage is recognized by its class: %s", (className) => {
    const value = row("10:00-10:30", className);

    expect(read(value, "2.1")).toMatchObject({
        status: "POSSIBLE_OUTAGE",
        emoji: "🟡",
        isOutage: true,
    });
    expect(build(value.values[0], 0, false)).toContain(
        "--status-color: #fafeb9",
    );
});

test("possible outage joins adjacent risks and remains distinct in the graph", async () => {
    const rows = [
        row("10:00-10:30", "off"),
        row("10:30-11:00", "text-muted item-possible-outage"),
        row("11:00-11:30", "on"),
    ];
    const { readQueueGraph } =
        await import("../../../utils/scheduleComparison.js");

    expect(groups(rows, ["2.1"], "2.1")).toEqual([[0, 1]]);
    expect(generate([[0, 1]], "2.1", rows)).toEqual([
        { time: "10:00-11:00", value: ["🔴 10:00-10:30", "🟡 10:30-11:00"] },
    ]);
    expect(readQueueGraph(rows, "2.1")).toEqual([
        { start: 600, end: 630, status: "OFF" },
        { start: 630, end: 660, status: "POSSIBLE_OUTAGE" },
        { start: 660, end: 690, status: "ENABLE" },
    ]);
});

test.each([
    ["on", "ENABLE", "#0cc951"],
    ["maybe", "PROBABLY", "#bbbf00"],
    ["off", "OFF", "#f96363"],
    ["extra", "SURE_OFF", "#ff3c3c"],
])(
    "existing status %s keeps its identity and HTML color",
    (selector, status, color) => {
        const value = row("10:00-10:30", `${selector} text-muted selected`);

        expect(read(value, "2.1").status).toBe(status);
        expect(build(value.values[0], 1, true)).toContain(
            `--status-color: ${color}`,
        );
    },
);

test.each([
    "text-muted",
    "item-possible-outage-ish",
    "item-possible-outage off",
    "on item-possible-outage",
])("unknown and conflicting classes remain errors: %s", (className) => {
    const value = row("10:00-10:30", className);

    expect(() => read(value, "2.1")).toThrow(TypeError);
    expect(() => build(value.values[0], 0, false)).toThrow(TypeError);
});

test("the new selector can be overridden without treating text-muted as a status", async () => {
    process.env.STATUS_POSSIBLE_OUTAGE = "custom-possible";
    jest.resetModules();
    const { readQueueInterval } =
        await import("../../../utils/readQueueInterval.js");

    expect(
        readQueueInterval(
            row("10:00-10:30", "text-muted custom-possible"),
            "2.1",
        ).status,
    ).toBe("POSSIBLE_OUTAGE");
    expect(() =>
        readQueueInterval(
            row("10:00-10:30", "text-muted item-possible-outage"),
            "2.1",
        ),
    ).toThrow(TypeError);
});
