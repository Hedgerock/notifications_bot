import { afterEach, expect, jest, test } from "@jest/globals";

import { isRowOfCurrentTime } from "../../../utils/isRowOfCurrentTime.js";
import { minutesUntil } from "../../../utils/minutesUntil.js";
import { getDayInfo } from "../../../utils/getDayInfo.js";
import { initFinalHtml } from "../../../utils/htmlUtils/initFinalHtml.js";

afterEach(() => {
    jest.useRealTimers();
});

test.each([
    ["2026-12-02T07:59:59.000Z", "10:00-10:30", false],
    ["2026-12-02T08:00:00.000Z", "10:00-10:30", true],
    ["2026-12-02T08:29:59.000Z", "10:00-10:30", true],
    ["2026-12-02T08:30:00.000Z", "10:00-10:30", false],
    ["2026-12-02T21:45:00.000Z", "23:30-00:00", true],
    ["2026-12-02T21:45:00.000Z", "23:30-24:00", true],
    ["2026-12-02T22:00:00.000Z", "23:30-00:00", false],
    ["2026-12-01T22:15:00.000Z", "00:00-00:30", true],
    ["2026-12-02T21:30:00.000Z", "23:00-01:00", true],
    ["2026-12-01T22:30:00.000Z", "23:00-01:00", false],
    ["2026-12-02T08:15:00.000Z", "00:00-24:00", true],
    ["2026-12-02T08:15:00.000Z", "00:00-00:00", false],
    ["2026-12-02T08:15:00.000Z", " 10:00 - 10:30 ", true],
    ["2026-12-02T07:15:00.000Z", "9:00-9:30", true],
    ["2024-03-31T00:45:00.000Z", "02:30-03:00", true],
    ["2024-03-31T01:15:00.000Z", "03:00-04:00", false],
    ["2024-10-27T00:15:00.000Z", "03:00-04:00", true],
    ["2024-10-27T01:15:00.000Z", "03:00-04:00", true],
])(
    "selects the interval %s / %s using the Kyiv calendar",
    (instant, range, expected) => {
        jest.useFakeTimers({ now: new Date(instant) });
        expect(isRowOfCurrentTime(range)).toBe(expected);
    },
);

test.each([null, undefined, ""])(
    "treats a missing interval %p as inactive",
    (range) => {
        expect(isRowOfCurrentTime(range)).toBe(false);
    },
);

test.each([
    "25:00-26:00",
    "10:60-11:00",
    "24:00-01:00",
    "10:00-24:01",
    "10:00",
    "invalid",
    "10:00-11:00-12:00",
    "10:00–11:00",
])("rejects malformed intervals explicitly: %s", (range) => {
    expect(() => isRowOfCurrentTime(range)).toThrow(TypeError);
    expect(() =>
        minutesUntil(new Date("2026-12-02T08:00:00.000Z"), range),
    ).toThrow(TypeError);
});

test.each([
    ["2026-12-02T07:45:00.000Z", "10:00-10:30", 15],
    ["2026-12-02T07:00:00.000Z", "9:30-10:00", 30],
    ["2026-12-02T08:00:59.000Z", "10:00-10:30", 0],
    ["2026-12-02T08:01:00.000Z", "10:00-10:30", -1],
    ["2026-12-02T21:00:00.000Z", "23:30-00:00", 30],
    ["2026-12-02T21:50:00.000Z", "00:10-00:30", -1420],
    ["2026-12-01T22:00:00.000Z", "00:00-00:30", 0],
])(
    "computes signed Kyiv clock minutes without wrapping past starts: %s / %s",
    (instant, range, expected) => {
        expect(minutesUntil(new Date(instant), range)).toBe(expected);
    },
);

test.each([
    [
        "2026-12-01T22:30:00.000Z",
        false,
        { day: "Ср", modifiedDate: "02", modifiedMonth: "12", year: 2026 },
    ],
    [
        "2026-12-01T22:30:00.000Z",
        true,
        { day: "Чт", modifiedDate: "03", modifiedMonth: "12", year: 2026 },
    ],
    [
        "2026-12-31T22:30:00.000Z",
        false,
        { day: "Пт", modifiedDate: "01", modifiedMonth: "01", year: 2027 },
    ],
    [
        "2026-12-31T22:30:00.000Z",
        true,
        { day: "Сб", modifiedDate: "02", modifiedMonth: "01", year: 2027 },
    ],
    [
        "2024-02-28T22:30:00.000Z",
        false,
        { day: "Чт", modifiedDate: "29", modifiedMonth: "02", year: 2024 },
    ],
    [
        "2024-02-28T22:30:00.000Z",
        true,
        { day: "Пт", modifiedDate: "01", modifiedMonth: "03", year: 2024 },
    ],
    [
        "2024-03-31T00:30:00.000Z",
        true,
        { day: "Пн", modifiedDate: "01", modifiedMonth: "04", year: 2024 },
    ],
])(
    "formats today's or tomorrow's calendar date in Kyiv: %s / %s",
    (instant, tomorrow, expected) => {
        jest.useFakeTimers({ now: new Date(instant) });
        expect(getDayInfo(tomorrow)).toEqual(expected);
    },
);

test("the HTML heading uses the same Kyiv day as bot messages", () => {
    jest.useFakeTimers({ now: new Date("2026-12-31T22:30:00.000Z") });
    expect(initFinalHtml("<table></table>")).toContain("Пт 01.01.2027");
});
