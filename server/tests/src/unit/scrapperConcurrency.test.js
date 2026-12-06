import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

import { createRedisMock } from "../../helpers/createRedisMock.js";
import { createActiveSchedule } from "../../helpers/createActiveSchedule.js";

const getRows = jest.fn();
const rows = [
    { time: "09:00-09:30", isCurrent: false, values: [] },
    { time: "10:00-10:30", isCurrent: true, values: [] },
];
const tomorrowRows = [{ time: "11:00-11:30", isCurrent: false, values: [] }];
const updatedRows = [
    {
        time: "10:00-10:30",
        isCurrent: true,
        values: [{ content: "1.1", className: "off" }],
    },
];
let redis;
let scrapper;

jest.unstable_mockModule("../../../utils/index.js", () => ({
    getRows,
    isRowOfCurrentTime: (time) => time === "10:00-10:30",
}));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { REDIS: redis },
}));

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
    });

    return { promise, resolve, reject };
}

function holdScrape() {
    const started = deferred();
    const result = deferred();

    getRows.mockImplementation(() => {
        started.resolve();

        return result.promise;
    });

    return { started: started.promise, ...result };
}

function expireActiveCache() {
    jest.setSystemTime(Date.now() + 300_001);
}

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

test("concurrent initialization performs one scrape and one Redis publication", async () => {
    const scrape = holdScrape();
    const requests = [scrapper.init(), scrapper.init(), scrapper.init()];

    await scrape.started;
    scrape.resolve({ rows, tomorrowRows });

    await Promise.all(requests);

    expect(getRows).toHaveBeenCalledTimes(1);
    expect(redis.multi).toHaveBeenCalledTimes(1);
    await expect(scrapper.getTomorrowCurrentRows()).resolves.toEqual(
        tomorrowRows,
    );
});

test("concurrent first readers initialize both days once", async () => {
    const scrape = holdScrape();
    const requests = [
        scrapper.getCurrentRows(),
        scrapper.getCurrentRows(),
        scrapper.getCurrentRows(),
    ];

    await scrape.started;
    scrape.resolve({ rows, tomorrowRows });

    await expect(Promise.all(requests)).resolves.toEqual([rows, rows, rows]);
    await expect(scrapper.getTomorrowCurrentRows()).resolves.toEqual(
        tomorrowRows,
    );
    await scrapper.init();
    expect(getRows).toHaveBeenCalledTimes(1);
    expect(redis.multi).toHaveBeenCalledTimes(1);
});

test.each(["init", "reader"])(
    "initialization and readers share a scrape when %s starts first",
    async (first) => {
        const scrape = holdScrape();
        let initialization;
        let current;

        if (first === "init") {
            initialization = scrapper.init();
            current = scrapper.getCurrentRows();
        } else {
            current = scrapper.getCurrentRows();
            initialization = scrapper.init();
        }

        const remaining = scrapper.getCurrentRowsFromActiveIndex();

        await scrape.started;
        scrape.resolve({ rows, tomorrowRows });

        await initialization;
        await expect(current).resolves.toEqual(rows);
        await expect(remaining).resolves.toEqual(rows.slice(1));
        expect(getRows).toHaveBeenCalledTimes(1);
        expect(redis.multi).toHaveBeenCalledTimes(1);
    },
);

test("a reader during initialization waits for the new result instead of returning an older Redis value", async () => {
    await redis.set(
        "schedule:active:v1",
        JSON.stringify(createActiveSchedule(updatedRows)),
        {
            EX: 300,
        },
    );
    const scrape = holdScrape();
    const initialization = scrapper.init();

    await scrape.started;
    const current = scrapper.getCurrentRows();

    scrape.resolve({ rows, tomorrowRows });

    await initialization;
    await expect(current).resolves.toEqual(rows);
    expect(getRows).toHaveBeenCalledTimes(1);
});

test("the first reader performs full initialization even if an active row cache already exists", async () => {
    await redis.set(
        "schedule:active:v1",
        JSON.stringify(createActiveSchedule(updatedRows)),
        {
            EX: 300,
        },
    );

    await expect(scrapper.getCurrentRows()).resolves.toEqual(rows);
    await expect(scrapper.getTomorrowCurrentRows()).resolves.toEqual(
        tomorrowRows,
    );
    await scrapper.init();
    expect(getRows).toHaveBeenCalledTimes(1);
});

test("overlapping readers share one Redis read when the active cache is fresh", async () => {
    await scrapper.init();
    redis.get.mockClear();
    getRows.mockClear();

    await expect(
        Promise.all([
            scrapper.getCurrentRows(),
            scrapper.getCurrentRows(),
            scrapper.getCurrentRows(),
        ]),
    ).resolves.toEqual([rows, rows, rows]);

    expect(redis.get).toHaveBeenCalledTimes(1);
    expect(getRows).not.toHaveBeenCalled();
});

test("overlapping readers of an expired cache perform one scrape and publication", async () => {
    await scrapper.init();
    expireActiveCache();
    redis.get.mockClear();
    const scrape = holdScrape();
    const requests = [
        scrapper.getCurrentRows(),
        scrapper.getCurrentRows(),
        scrapper.getCurrentRows(),
    ];

    await scrape.started;
    scrape.resolve({ rows: updatedRows, tomorrowRows: null });

    await expect(Promise.all(requests)).resolves.toEqual([
        updatedRows,
        updatedRows,
        updatedRows,
    ]);
    expect(redis.get).toHaveBeenCalledTimes(1);
    expect(getRows).toHaveBeenCalledTimes(2);
    expect(redis.multi).toHaveBeenCalledTimes(2);
});

test("a slow Redis miss and a late reader cannot start duplicate scrapes", async () => {
    await scrapper.init();
    expireActiveCache();
    redis.get.mockClear();
    const cacheRead = deferred();

    redis.get.mockImplementationOnce(() => cacheRead.promise);
    const scrape = holdScrape();

    const first = scrapper.getCurrentRows();
    const second = scrapper.getCurrentRows();

    cacheRead.resolve(null);
    await scrape.started;
    const late = scrapper.getCurrentRows();

    scrape.resolve({ rows: updatedRows, tomorrowRows: null });

    await expect(Promise.all([first, second, late])).resolves.toEqual([
        updatedRows,
        updatedRows,
        updatedRows,
    ]);
    expect(redis.get).toHaveBeenCalledTimes(1);
    expect(getRows).toHaveBeenCalledTimes(2);
    expect(redis.multi).toHaveBeenCalledTimes(2);
});

test("late readers also wait for the existing Redis publication", async () => {
    await scrapper.init();
    expireActiveCache();
    redis.get.mockClear();
    getRows.mockResolvedValue({ rows: updatedRows, tomorrowRows: null });
    const commitStarted = deferred();
    const commitGate = deferred();
    const createTransaction = redis.multi.getMockImplementation();

    redis.multi.mockImplementationOnce(() => {
        const transaction = createTransaction();
        const execute = transaction.exec.bind(transaction);

        transaction.exec = async () => {
            commitStarted.resolve();
            await commitGate.promise;

            return execute();
        };

        return transaction;
    });

    const first = scrapper.getCurrentRows();

    await commitStarted.promise;
    const late = scrapper.getCurrentRows();

    commitGate.resolve();

    await expect(Promise.all([first, late])).resolves.toEqual([
        updatedRows,
        updatedRows,
    ]);
    expect(redis.get).toHaveBeenCalledTimes(1);
    expect(getRows).toHaveBeenCalledTimes(2);
    expect(redis.multi).toHaveBeenCalledTimes(2);
});

test.each(["initialization", "refresh"])(
    "all waiters receive the same %s failure and a later request can retry",
    async (phase) => {
        if (phase === "refresh") {
            await scrapper.init();
            expireActiveCache();
        }

        const previousCalls = getRows.mock.calls.length;
        const scrape = holdScrape();
        const error = new Error("source temporarily unavailable");
        const requests =
            phase === "initialization"
                ? [scrapper.init(), scrapper.getCurrentRows(), scrapper.init()]
                : [
                      scrapper.getCurrentRows(),
                      scrapper.getCurrentRows(),
                      scrapper.getCurrentRows(),
                  ];
        const settled = Promise.allSettled(requests);

        await scrape.started;
        scrape.reject(error);

        const outcomes = await settled;

        for (const outcome of outcomes) {
            expect(outcome.status).toBe("rejected");
            expect(outcome.reason).toBe(error);
        }

        expect(getRows).toHaveBeenCalledTimes(previousCalls + 1);

        getRows.mockResolvedValue({ rows: updatedRows, tomorrowRows: null });
        await expect(scrapper.getCurrentRows()).resolves.toEqual(updatedRows);
        expect(getRows).toHaveBeenCalledTimes(previousCalls + 2);
    },
);

test("a shared Redis read failure is propagated and does not block a later retry", async () => {
    await scrapper.init();
    expireActiveCache();
    redis.get.mockClear();
    const error = new Error("Redis read failed");

    redis.get.mockRejectedValueOnce(error);
    const outcomes = await Promise.allSettled([
        scrapper.getCurrentRows(),
        scrapper.getCurrentRows(),
    ]);

    for (const outcome of outcomes) {
        expect(outcome.status).toBe("rejected");
        expect(outcome.reason).toBe(error);
    }

    expect(redis.get).toHaveBeenCalledTimes(1);
    expect(getRows).toHaveBeenCalledTimes(1);

    await expect(scrapper.getCurrentRows()).resolves.toEqual(rows);
    expect(getRows).toHaveBeenCalledTimes(2);
});

test("a shared Redis publication failure is propagated and a later request can retry", async () => {
    await scrapper.init();
    expireActiveCache();
    const error = new Error("Redis commit failed before execution");

    redis.multi.mockReturnValueOnce({
        set: jest.fn().mockReturnThis(),
        del: jest.fn().mockReturnThis(),
        exec: jest.fn().mockRejectedValue(error),
    });
    const outcomes = await Promise.allSettled([
        scrapper.getCurrentRows(),
        scrapper.getCurrentRows(),
    ]);

    for (const outcome of outcomes) {
        expect(outcome.status).toBe("rejected");
        expect(outcome.reason).toBe(error);
    }

    expect(getRows).toHaveBeenCalledTimes(2);

    await expect(scrapper.getCurrentRows()).resolves.toEqual(rows);
    expect(getRows).toHaveBeenCalledTimes(3);
});

test("a cached JSON parse error is shared and does not block recovery after the cache is repaired", async () => {
    await scrapper.init();
    await redis.set("schedule:active:v1", "invalid JSON", { EX: 300 });

    const outcomes = await Promise.allSettled([
        scrapper.getCurrentRows(),
        scrapper.getCurrentRows(),
    ]);

    for (const outcome of outcomes) {
        expect(outcome.status).toBe("rejected");
        expect(outcome.reason).toBeInstanceOf(SyntaxError);
    }

    expect(outcomes[0].reason).toBe(outcomes[1].reason);

    await redis.set(
        "schedule:active:v1",
        JSON.stringify(createActiveSchedule(updatedRows)),
        {
            EX: 300,
        },
    );
    await expect(scrapper.getCurrentRows()).resolves.toEqual(updatedRows);
    expect(getRows).toHaveBeenCalledTimes(1);
});

test("completed operations release the shared request so later calls can read and refresh again", async () => {
    await scrapper.init();
    await expect(scrapper.getCurrentRows()).resolves.toEqual(rows);
    await redis.set(
        "schedule:active:v1",
        JSON.stringify(createActiveSchedule(updatedRows)),
        {
            EX: 300,
        },
    );
    await expect(scrapper.getCurrentRows()).resolves.toEqual(updatedRows);
    expireActiveCache();
    getRows.mockResolvedValue({ rows, tomorrowRows });

    await expect(scrapper.getCurrentRows()).resolves.toEqual(rows);
    expect(getRows).toHaveBeenCalledTimes(2);
});
