import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

import { createRedisMock } from "../../helpers/createRedisMock.js";
import { createActiveSchedule } from "../../helpers/createActiveSchedule.js";

const getRows = jest.fn();
const keys = {
    rows: "rows:latest",
    tomorrow: "tomorrow_rows:latest",
    involved: "involved_queues",
    tomorrowInvolved: "involved_tommorow_queues",
    snapshot: "schedule:last_successful:v1",
    active: "schedule:active:v1",
};
const rows = [{ time: "10:00-10:30", isCurrent: true, values: [] }];
const tomorrowRows = [{ time: "11:00-11:30", isCurrent: false, values: [] }];
const nextRows = [{ time: "12:00-12:30", isCurrent: false, values: [] }];
let redis;
let scrapper;

jest.unstable_mockModule("../../../utils/index.js", () => ({
    getRows,
    isRowOfCurrentTime: (time) => time === "10:00-10:30",
}));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { REDIS: redis },
}));

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers({ now: new Date("2026-12-01T08:00:00.000Z") });
    redis = createRedisMock();
    getRows.mockReset().mockResolvedValue({ rows, tomorrowRows });
    const { getScrapper } =
        await import("../../../service/scrapper/ScrapperService.js");

    scrapper = getScrapper();
});

afterEach(() => {
    jest.useRealTimers();
});

async function read(key) {
    const value = await redis.get(key);

    return value === null ? null : JSON.parse(value);
}

async function seedPreviousData() {
    const snapshot = {
        schemaVersion: 1,
        scheduleDate: "2026-12-01",
        fetchedAt: "2026-12-01T07:55:00.000Z",
        rows,
        tomorrowRows,
    };

    await redis.set(keys.rows, JSON.stringify(rows), { EX: 300 });
    await redis.set(keys.tomorrow, JSON.stringify(tomorrowRows), { EX: 300 });
    await redis.set(keys.involved, JSON.stringify({ previous: "today" }), {
        EX: 180,
    });
    await redis.set(
        keys.tomorrowInvolved,
        JSON.stringify({ previous: "tomorrow" }),
        { EX: 180 },
    );
    await redis.set(keys.snapshot, JSON.stringify(snapshot));
    await redis.set(
        keys.active,
        JSON.stringify(createActiveSchedule(rows, tomorrowRows, snapshot)),
        { EX: 300 },
    );

    return snapshot;
}

test("a failed scrape preserves existing rows, derived caches, and the previous snapshot", async () => {
    const snapshot = await seedPreviousData();
    const error = new Error("source unavailable");

    getRows.mockRejectedValue(error);

    await expect(scrapper.init()).rejects.toBe(error);

    await expect(read(keys.rows)).resolves.toEqual(rows);
    await expect(read(keys.tomorrow)).resolves.toEqual(tomorrowRows);
    await expect(read(keys.involved)).resolves.toEqual({ previous: "today" });
    await expect(read(keys.tomorrowInvolved)).resolves.toEqual({
        previous: "tomorrow",
    });
    await expect(read(keys.snapshot)).resolves.toEqual(snapshot);
    await expect(read(keys.active)).resolves.toMatchObject({ snapshot });
});

test("stores a dated snapshot alongside the active rows after a successful scrape", async () => {
    await scrapper.init();

    await expect(scrapper.getLastSuccessfulSnapshot()).resolves.toEqual({
        schemaVersion: 1,
        scheduleDate: "2026-12-01",
        fetchedAt: "2026-12-01T08:00:00.000Z",
        rows,
        tomorrowRows,
    });
    await expect(read(keys.active)).resolves.toMatchObject({
        snapshot: { rows, tomorrowRows },
    });
    await expect(read(keys.rows)).resolves.toBeNull();
    await expect(read(keys.tomorrow)).resolves.toBeNull();
});

test.each([300_001, 86_400_000])(
    "retains the snapshot after %i ms but propagates refresh errors instead of using it",
    async (elapsed) => {
        await scrapper.init();
        const snapshot = await read(keys.snapshot);

        jest.setSystemTime(Date.now() + elapsed);
        const error = new Error("refresh failed");

        getRows.mockRejectedValue(error);

        await expect(scrapper.getCurrentRows()).rejects.toBe(error);
        await expect(read(keys.rows)).resolves.toBeNull();
        await expect(read(keys.active)).resolves.toBeNull();
        await expect(scrapper.getLastSuccessfulSnapshot()).resolves.toEqual(
            snapshot,
        );
        expect(getRows).toHaveBeenCalledTimes(2);
    },
);

test("does not manufacture an empty schedule after a first-start failure", async () => {
    const error = new Error("first scrape failed");

    getRows.mockRejectedValue(error);

    await expect(scrapper.init()).rejects.toBe(error);
    await expect(read(keys.rows)).resolves.toBeNull();
    await expect(read(keys.snapshot)).resolves.toBeNull();
});

test("returns null when no last successful snapshot exists", async () => {
    await expect(scrapper.getLastSuccessfulSnapshot()).resolves.toBeNull();
    expect(getRows).not.toHaveBeenCalled();
});

test("can retry initialization successfully after a scrape failure", async () => {
    const error = new Error("temporary failure");

    getRows
        .mockRejectedValueOnce(error)
        .mockResolvedValue({ rows: nextRows, tomorrowRows: null });

    await expect(scrapper.init()).rejects.toBe(error);
    await scrapper.init();

    await expect(scrapper.getCurrentRows()).resolves.toEqual(nextRows);
    await expect(read(keys.snapshot)).resolves.toMatchObject({
        rows: nextRows,
        tomorrowRows: null,
    });
    expect(getRows).toHaveBeenCalledTimes(2);
});

test("replaces the snapshot and invalidates derived caches only after a successful scrape", async () => {
    await seedPreviousData();
    getRows.mockResolvedValue({ rows: nextRows, tomorrowRows });

    await scrapper.init();

    await expect(read(keys.active)).resolves.toMatchObject({
        snapshot: { rows: nextRows },
    });
    await expect(read(keys.rows)).resolves.toBeNull();
    await expect(read(keys.snapshot)).resolves.toMatchObject({
        rows: nextRows,
    });
    await expect(read(keys.involved)).resolves.toBeNull();
    await expect(read(keys.tomorrowInvolved)).resolves.toBeNull();
});

test("removes a previous tomorrow cache when the new schedule has no tomorrow tab", async () => {
    await seedPreviousData();
    getRows.mockResolvedValue({ rows: nextRows, tomorrowRows: null });

    await scrapper.init();

    await expect(read(keys.tomorrow)).resolves.toBeNull();
    await expect(scrapper.getTomorrowCurrentRows()).resolves.toBeNull();
    await expect(read(keys.snapshot)).resolves.toMatchObject({
        tomorrowRows: null,
    });
});

test("labels the schedule date in Europe/Kyiv independently of the process timezone", async () => {
    jest.setSystemTime(new Date("2026-12-01T22:30:00.000Z"));

    await scrapper.init();

    await expect(read(keys.snapshot)).resolves.toMatchObject({
        scheduleDate: "2026-12-02",
        fetchedAt: "2026-12-01T22:30:00.000Z",
    });
});

test("records completion time for a scrape that stays within the same calendar day", async () => {
    getRows.mockImplementation(async () => {
        jest.setSystemTime(new Date("2026-12-01T08:01:00.000Z"));

        return { rows, tomorrowRows };
    });

    await scrapper.init();

    await expect(read(keys.snapshot)).resolves.toMatchObject({
        scheduleDate: "2026-12-01",
        fetchedAt: "2026-12-01T08:01:00.000Z",
    });
});

test("does not publish a scrape that crosses midnight in Europe/Kyiv", async () => {
    const snapshot = await seedPreviousData();

    jest.setSystemTime(new Date("2026-12-01T21:59:59.000Z"));
    getRows.mockImplementation(async () => {
        jest.setSystemTime(new Date("2026-12-01T22:00:01.000Z"));

        return { rows: nextRows, tomorrowRows };
    });

    await expect(scrapper.init()).rejects.toThrow("календарный день");
    await expect(read(keys.snapshot)).resolves.toEqual(snapshot);
    expect(redis.multi).not.toHaveBeenCalled();
});

test.each([
    { rows: null, tomorrowRows },
    { rows: [null], tomorrowRows },
    { rows, tomorrowRows: undefined },
    { rows, tomorrowRows: { invalid: true } },
])(
    "does not overwrite the previous snapshot with invalid result shapes: %p",
    async (result) => {
        const snapshot = await seedPreviousData();

        getRows.mockResolvedValue(result);

        await expect(scrapper.init()).rejects.toBeInstanceOf(TypeError);
        await expect(read(keys.snapshot)).resolves.toEqual(snapshot);
        await expect(read(keys.rows)).resolves.toEqual(rows);
    },
);

test("preserves the existing empty-array result contract", async () => {
    getRows.mockResolvedValue({ rows: [], tomorrowRows: null });

    await scrapper.init();

    await expect(scrapper.getCurrentRows()).resolves.toEqual([]);
    await expect(read(keys.snapshot)).resolves.toMatchObject({
        rows: [],
        tomorrowRows: null,
    });
});

test("propagates a rejected Redis commit and does not expose a stale tomorrow value", async () => {
    await scrapper.init();
    const previousSnapshot = await read(keys.snapshot);

    jest.setSystemTime(Date.now() + 300_001);
    getRows.mockResolvedValue({ rows: nextRows, tomorrowRows: null });
    const error = new Error("Redis commit failed before execution");
    const transaction = {
        set: jest.fn().mockReturnThis(),
        del: jest.fn().mockReturnThis(),
        exec: jest.fn().mockRejectedValue(error),
    };

    redis.multi.mockReturnValueOnce(transaction);

    await expect(scrapper.getCurrentRows()).rejects.toBe(error);
    getRows.mockRejectedValue(error);
    await expect(scrapper.getTomorrowCurrentRows()).rejects.toBe(error);
    await expect(read(keys.active)).resolves.toBeNull();
    await expect(read(keys.snapshot)).resolves.toEqual(previousSnapshot);
});
