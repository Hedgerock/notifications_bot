import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

import { createRedisMock } from "../../helpers/createRedisMock.js";

const getRows = jest.fn();
const oldRows = [
    {
        time: "00:00-24:00",
        isCurrent: true,
        values: [{ content: "1.1", className: "old" }],
    },
];
const newRows = [
    {
        time: "00:00-24:00",
        isCurrent: true,
        values: [{ content: "1.2", className: "new" }],
    },
];
let redis;
let scrapper;

jest.unstable_mockModule("../../../utils/getRows.js", () => ({ getRows }));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { REDIS: redis },
}));

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers({ now: new Date("2026-12-02T21:59:50.000Z") });
    redis = createRedisMock();
    getRows
        .mockReset()
        .mockResolvedValue({ rows: oldRows, tomorrowRows: newRows });
    const { getScrapper } =
        await import("../../../service/scrapper/ScrapperService.js");

    scrapper = getScrapper();
});

afterEach(() => jest.useRealTimers());

test("publishes a dated active record with a revision and removes legacy caches", async () => {
    for (const key of [
        "rows:latest",
        "tomorrow_rows:latest",
        "involved_queues",
        "involved_tommorow_queues",
        "html:latest",
    ]) {
        await redis.set(key, "old legacy value");
    }

    await scrapper.init();

    const active = JSON.parse(await redis.get("schedule:active:v1"));

    expect(active).toMatchObject({
        schemaVersion: 1,
        revision: expect.any(String),
        snapshot: {
            schemaVersion: 1,
            scheduleDate: "2026-12-02",
            rows: oldRows,
            tomorrowRows: newRows,
        },
    });
    expect(active.revision.length).toBeGreaterThan(0);

    for (const key of [
        "rows:latest",
        "tomorrow_rows:latest",
        "involved_queues",
        "involved_tommorow_queues",
        "html:latest",
    ]) {
        await expect(redis.get(key)).resolves.toBeNull();
    }
});

test("midnight invalidates a still-unexpired active record", async () => {
    await scrapper.init();
    jest.setSystemTime(new Date("2026-12-02T22:00:10.000Z"));
    getRows.mockResolvedValue({ rows: newRows, tomorrowRows: null });

    await expect(scrapper.getCurrentRows()).resolves.toEqual(newRows);
    expect(getRows).toHaveBeenCalledTimes(2);
});

test("tomorrow is refreshed after midnight instead of reusing yesterday's in-memory value", async () => {
    await scrapper.init();
    jest.setSystemTime(new Date("2026-12-02T22:00:10.000Z"));
    getRows.mockResolvedValue({ rows: newRows, tomorrowRows: null });

    await expect(scrapper.getTomorrowCurrentRows()).resolves.toBeNull();
    expect(getRows).toHaveBeenCalledTimes(2);
});

test("a source failure after midnight is propagated to both days without using the recovery snapshot", async () => {
    await scrapper.init();
    const previous = await scrapper.getLastSuccessfulSnapshot();

    jest.setSystemTime(new Date("2026-12-02T22:00:10.000Z"));
    const error = new Error("source unavailable");

    getRows.mockRejectedValue(error);

    const outcomes = await Promise.allSettled([
        scrapper.getCurrentRows(),
        scrapper.getTomorrowCurrentRows(),
    ]);

    for (const outcome of outcomes) {
        expect(outcome.status).toBe("rejected");
        expect(outcome.reason).toBe(error);
    }

    await expect(scrapper.getLastSuccessfulSnapshot()).resolves.toEqual(
        previous,
    );
    expect(getRows).toHaveBeenCalledTimes(2);
});

test("a first tomorrow request initializes a complete fresh schedule", async () => {
    await expect(scrapper.getTomorrowCurrentRows()).resolves.toEqual(newRows);
    expect(getRows).toHaveBeenCalledTimes(1);
});

test.each([-600_000, 60_000])(
    "rejects stale or future fetch timestamps even if Redis TTL was extended: %i",
    async (offset) => {
        jest.setSystemTime(new Date("2026-12-02T08:00:00.000Z"));
        await scrapper.init();
        const snapshot = await scrapper.getLastSuccessfulSnapshot();

        snapshot.fetchedAt = new Date(Date.now() + offset).toISOString();
        await redis.set(
            "schedule:active:v1",
            JSON.stringify({ schemaVersion: 1, revision: "old", snapshot }),
            { EX: 300 },
        );
        getRows.mockResolvedValue({ rows: newRows, tomorrowRows: null });

        await expect(scrapper.getCurrentRows()).resolves.toEqual(newRows);
        expect(getRows).toHaveBeenCalledTimes(2);
    },
);

test("validates the date after a slow cache read crosses midnight", async () => {
    await scrapper.init();
    const previous = await redis.get("schedule:active:v1");
    let finishRead;

    redis.get.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                finishRead = resolve;
            }),
    );
    const result = scrapper.getCurrentRows();

    jest.setSystemTime(new Date("2026-12-02T22:00:10.000Z"));
    getRows.mockResolvedValue({ rows: newRows, tomorrowRows: null });
    finishRead(previous);

    await expect(result).resolves.toEqual(newRows);
    expect(getRows).toHaveBeenCalledTimes(2);
});

test("does not return a previous-day schedule when Redis publication finishes after midnight", async () => {
    const createTransaction = redis.multi.getMockImplementation();

    redis.multi.mockImplementationOnce(() => {
        const transaction = createTransaction();
        const execute = transaction.exec.bind(transaction);

        transaction.exec = async () => {
            const result = await execute();

            jest.setSystemTime(new Date("2026-12-02T22:00:10.000Z"));

            return result;
        };

        return transaction;
    });

    await expect(scrapper.getCurrentRows()).rejects.toThrow("устарел");
    getRows.mockResolvedValue({ rows: newRows, tomorrowRows: null });
    await expect(scrapper.getCurrentRows()).resolves.toEqual(newRows);
});

test("each successful publication has a distinct revision even with the same clock and data", async () => {
    await scrapper.init();
    const first = JSON.parse(await redis.get("schedule:active:v1"));

    await redis.del("schedule:active:v1");
    await scrapper.getCurrentRows();
    const second = JSON.parse(await redis.get("schedule:active:v1"));

    expect(second.revision).not.toBe(first.revision);
});

test.each([
    null,
    { schemaVersion: 2, revision: "unknown" },
    { schemaVersion: 1, revision: "" },
    {
        schemaVersion: 1,
        revision: "broken-date",
        snapshot: {
            schemaVersion: 1,
            fetchedAt: "invalid",
            scheduleDate: "2026-12-02",
            rows: [],
            tomorrowRows: null,
        },
    },
])(
    "a malformed active record is rejected without replacing the recovery snapshot: %j",
    async (invalid) => {
        await scrapper.init();
        const previous = await scrapper.getLastSuccessfulSnapshot();

        await redis.set("schedule:active:v1", JSON.stringify(invalid), {
            EX: 300,
        });

        await expect(scrapper.getCurrentRows()).rejects.toBeInstanceOf(
            TypeError,
        );
        await expect(scrapper.getLastSuccessfulSnapshot()).resolves.toEqual(
            previous,
        );
        expect(getRows).toHaveBeenCalledTimes(1);
    },
);
