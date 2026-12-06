import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

import { createRedisMock } from "../../helpers/createRedisMock.js";
import { isRowOfCurrentTime } from "../../../utils/isRowOfCurrentTime.js";

const getRows = jest.fn();
const rows = [
    { time: "09:00-09:30", isCurrent: false, values: [] },
    { time: "10:00-10:30", isCurrent: true, values: [] },
    { time: "10:30-11:00", isCurrent: false, values: [] },
];
let redis;
let scrapper;

jest.unstable_mockModule("../../../utils/index.js", () => ({
    getRows,
    isRowOfCurrentTime,
}));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { REDIS: redis },
}));

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers({ now: new Date("2026-12-02T08:29:00.000Z") });
    redis = createRedisMock();
    getRows.mockReset().mockResolvedValue({ rows, tomorrowRows: null });
    const { getScrapper } =
        await import("../../../service/scrapper/ScrapperService.js");

    scrapper = getScrapper();
});

afterEach(() => {
    jest.useRealTimers();
});

test("recomputes the active index when time advances within the same cached schedule", async () => {
    await scrapper.init();
    await expect(scrapper.getActiveIndex()).resolves.toBe(1);
    jest.setSystemTime(new Date("2026-12-02T08:30:00.000Z"));

    await expect(scrapper.getActiveIndex()).resolves.toBe(2);
    await expect(scrapper.getCurrentRowsFromActiveIndex()).resolves.toEqual(
        rows.slice(2),
    );
    expect(getRows).toHaveBeenCalledTimes(1);
    expect(redis.multi).toHaveBeenCalledTimes(1);
});

test.each([
    ["2026-12-02T06:50:00.000Z", rows],
    ["2026-12-02T07:45:00.000Z", rows.slice(1)],
    ["2026-12-02T09:00:00.000Z", []],
])(
    "returns future rows or an empty result when no interval is active: %s",
    async (instant, expected) => {
        jest.setSystemTime(new Date(instant));
        await scrapper.init();

        await expect(scrapper.getActiveIndex()).resolves.toBe(-1);
        await expect(scrapper.getCurrentRowsFromActiveIndex()).resolves.toEqual(
            expected,
        );
    },
);

test.each([
    ["2026-12-02T06:50:00.000Z", 0],
    ["2026-12-02T07:45:00.000Z", 1],
    ["2026-12-02T08:15:00.000Z", 2],
    ["2026-12-02T08:45:00.000Z", -1],
    ["2026-12-02T09:00:00.000Z", -1],
])(
    "finds the next index without wrapping to the beginning of today's schedule: %s",
    async (instant, expected) => {
        jest.setSystemTime(new Date(instant));
        await scrapper.init();

        await expect(scrapper.getNextActiveIndex()).resolves.toBe(expected);
    },
);

test("returns no active or next index for an empty schedule", async () => {
    getRows.mockResolvedValue({ rows: [], tomorrowRows: null });
    await scrapper.init();

    await expect(scrapper.getActiveIndex()).resolves.toBe(-1);
    await expect(scrapper.getNextActiveIndex()).resolves.toBe(-1);
    await expect(scrapper.getCurrentRowsFromActiveIndex()).resolves.toEqual([]);
});

test("keeps the last half-hour interval active when its endpoint is 00:00", async () => {
    jest.setSystemTime(new Date("2026-12-02T21:45:00.000Z"));
    const lastRows = [{ time: "23:30-00:00", isCurrent: false, values: [] }];

    getRows.mockResolvedValue({ rows: lastRows, tomorrowRows: null });
    await scrapper.init();

    await expect(scrapper.getActiveIndex()).resolves.toBe(0);
    await expect(scrapper.getCurrentRowsFromActiveIndex()).resolves.toEqual(
        lastRows,
    );
    await expect(scrapper.getNextActiveIndex()).resolves.toBe(-1);
});

test("skips rows without a time when choosing a future interval", async () => {
    jest.setSystemTime(new Date("2026-12-02T06:50:00.000Z"));
    const withHeader = [{ time: null, isCurrent: false, values: [] }, ...rows];

    getRows.mockResolvedValue({ rows: withHeader, tomorrowRows: null });
    await scrapper.init();

    await expect(scrapper.getNextActiveIndex()).resolves.toBe(1);
    await expect(scrapper.getCurrentRowsFromActiveIndex()).resolves.toEqual(
        rows,
    );
});

test.each(["today", "tomorrow"])(
    "an invalid %s interval cannot overwrite the previous snapshot",
    async (day) => {
        await scrapper.init();
        const previous = await scrapper.getLastSuccessfulSnapshot();

        jest.setSystemTime(Date.now() + 300_001);
        const invalidRows = [
            { time: "25:00-26:00", isCurrent: false, values: [] },
        ];

        getRows.mockResolvedValue(
            day === "today"
                ? { rows: invalidRows, tomorrowRows: null }
                : { rows, tomorrowRows: invalidRows },
        );

        await expect(scrapper.getCurrentRows()).rejects.toBeInstanceOf(
            TypeError,
        );
        await expect(scrapper.getLastSuccessfulSnapshot()).resolves.toEqual(
            previous,
        );
        expect(redis.multi).toHaveBeenCalledTimes(1);
    },
);
