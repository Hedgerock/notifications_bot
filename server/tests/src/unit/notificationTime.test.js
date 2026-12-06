import { expect, test } from "@jest/globals";

import {
    getNotificationStart,
    isInNotificationWindow,
} from "../../../utils/notificationTime.js";

test.each([
    ["2026-12-03", "10:00-10:30", "2026-12-03T08:00:00.000Z"],
    ["2026-07-03", "10:00-10:30", "2026-07-03T07:00:00.000Z"],
    ["2026-12-04", "00:10-00:30", "2026-12-03T22:10:00.000Z"],
    ["2027-01-01", "00:00-00:30", "2026-12-31T22:00:00.000Z"],
    ["2024-02-29", " 9:30 - 10:00 ", "2024-02-29T07:30:00.000Z"],
    ["2024-03-31", "02:30-03:00", "2024-03-31T00:30:00.000Z"],
    ["2024-03-31", "04:30-05:00", "2024-03-31T01:30:00.000Z"],
    ["2024-10-27", "03:30-04:00", "2024-10-27T00:30:00.000Z"],
    ["2024-10-27", "04:30-05:00", "2024-10-27T02:30:00.000Z"],
    ["2026-12-03", "23:30-00:00", "2026-12-03T21:30:00.000Z"],
])("resolves %s / %s as a Kyiv instant", (day, range, expected) => {
    expect(new Date(getNotificationStart(day, range)).toISOString()).toBe(
        expected,
    );
});

test.each(["03:00-03:30", "03:30-04:00"])(
    "does not normalize nonexistent Kyiv time %s",
    (range) => {
        expect(getNotificationStart("2024-03-31", range)).toBeNull();
    },
);
test("a zero-duration interval has no notification start", () => {
    expect(getNotificationStart("2026-12-03", "00:00-00:00")).toBeNull();
});
test.each([
    "2026-02-29",
    "2026-02-30",
    "2026-13-01",
    "2026-12-32",
    "03.12.2026",
    null,
])("rejects an invalid schedule date %s", (day) =>
    expect(() => getNotificationStart(day, "10:00-11:00")).toThrow(TypeError),
);
test("validates the complete interval", () => {
    expect(() => getNotificationStart("2026-12-03", "10:00-24:01")).toThrow(
        TypeError,
    );
});
const start = Date.parse("2026-12-03T08:00:00.000Z");

test.each([
    [15 * 60_000 + 1, false],
    [15 * 60_000, true],
    [15 * 60_000 - 1, true],
    [60_000, true],
    [1, true],
    [0, false],
    [-1, false],
])(
    "uses the exact open start boundary and closed lead boundary (%i ms)",
    (remaining, expected) => {
        expect(
            isInNotificationWindow(start, new Date(start - remaining), 15),
        ).toBe(expected);
    },
);
test.each([0, -15, NaN, Infinity, "15"])("rejects invalid lead %p", (lead) => {
    expect(() =>
        isInNotificationWindow(start, new Date(start - 1), lead),
    ).toThrow(RangeError);
});
test("elapsed time, rather than wall-clock subtraction, determines spring and autumn windows", () => {
    const spring = getNotificationStart("2024-03-31", "04:30-05:00");
    const autumn = getNotificationStart("2024-10-27", "04:30-05:00");

    expect(
        isInNotificationWindow(spring, new Date("2024-03-31T00:30:00Z"), 60),
    ).toBe(true);
    expect(
        isInNotificationWindow(autumn, new Date("2024-10-27T00:30:00Z"), 60),
    ).toBe(false);
    expect(
        isInNotificationWindow(autumn, new Date("2024-10-27T00:30:00Z"), 120),
    ).toBe(true);
});
