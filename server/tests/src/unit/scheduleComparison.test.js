import { expect, test } from "@jest/globals";

import {
    compareGraphs,
    statusText,
} from "../../../utils/scheduleComparison.js";
const s = (start, end, status) => ({ start, end, status });

test("identical schedules do not create an update", () =>
    expect(
        compareGraphs([s(0, 1440, "ENABLE")], [s(0, 1440, "ENABLE")]),
    ).toEqual([]));
test("only the changed segment is returned, including green to outage", () => {
    expect(
        compareGraphs(
            [s(0, 1440, "ENABLE")],
            [s(0, 600, "ENABLE"), s(600, 630, "OFF"), s(630, 1440, "ENABLE")],
        ),
    ).toEqual([{ start: 600, end: 630, before: "ENABLE", after: "OFF" }]);
});
test("cancellation returns the former outage as a green change", () => {
    expect(
        compareGraphs([s(600, 630, "OFF")], [s(600, 630, "ENABLE")]),
    ).toEqual([{ start: 600, end: 630, before: "OFF", after: "ENABLE" }]);
});
test("OFF and SURE_OFF are different even though the old emojis matched", () => {
    expect(
        compareGraphs([s(600, 630, "OFF")], [s(600, 630, "SURE_OFF")]),
    ).toHaveLength(1);
    expect(statusText("SURE_OFF")).toContain("Дополнительное");
});
test("shifted boundaries show only added and removed spans", () => {
    expect(
        compareGraphs(
            [s(0, 600, "ENABLE"), s(600, 660, "OFF"), s(660, 1440, "ENABLE")],
            [s(0, 630, "ENABLE"), s(630, 690, "OFF"), s(690, 1440, "ENABLE")],
        ),
    ).toEqual([
        { start: 600, end: 630, before: "OFF", after: "ENABLE" },
        { start: 660, end: 690, before: "ENABLE", after: "OFF" },
    ]);
});
test("past changes are ignored, while active and future changed slots remain", () => {
    expect(
        compareGraphs([s(0, 1440, "OFF")], [s(0, 1440, "ENABLE")], 1440),
    ).toEqual([]);
    expect(
        compareGraphs([s(600, 630, "OFF")], [s(600, 630, "ENABLE")], 620),
    ).toHaveLength(1);
});
test("missing source coverage is not invented as green", () =>
    expect(compareGraphs([], [s(600, 630, "OFF")])).toEqual([
        { start: 600, end: 630, before: null, after: "OFF" },
    ]));
