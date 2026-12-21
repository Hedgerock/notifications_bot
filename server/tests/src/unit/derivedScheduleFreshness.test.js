import {
    afterAll,
    afterEach,
    beforeEach,
    expect,
    jest,
    test,
} from "@jest/globals";

import { createRedisMock } from "../../helpers/createRedisMock.js";

const getRows = jest.fn();
const rows = [
    {
        time: "10:00-10:30",
        isCurrent: true,
        values: [{ content: "1.1", className: "cell status off" }],
    },
    {
        time: "10:30-11:00",
        isCurrent: false,
        values: [{ content: "1.1", className: "cell status on" }],
    },
];
const originalEnabled = process.env.STATUS_ENABLE;
const originalOff = process.env.STATUS_OFF;
let redis;
let queue;
let html;

jest.unstable_mockModule("../../../utils/getRows.js", () => ({ getRows }));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { REDIS: redis },
}));

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers({ now: new Date("2026-12-02T08:29:50.000Z") });
    process.env.STATUS_ENABLE = "on";
    process.env.STATUS_OFF = "off";
    redis = createRedisMock();
    getRows.mockReset().mockResolvedValue({ rows, tomorrowRows: rows });
    const { getQueue } = await import("../../../service/queue/QueueService.js");
    const { getHtmlService } =
        await import("../../../service/html/HtmlService.js");

    queue = getQueue();
    jest.spyOn(queue, "getQueues").mockReturnValue([{ code: "1.1" }]);
    html = getHtmlService();
});

afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
});
afterAll(() => {
    if (originalEnabled === undefined) {
        delete process.env.STATUS_ENABLE;
    } else {
        process.env.STATUS_ENABLE = originalEnabled;
    }

    if (originalOff === undefined) {
        delete process.env.STATUS_OFF;
    } else {
        process.env.STATUS_OFF = originalOff;
    }
});

test("queue results move to the next interval while the source snapshot remains cached", async () => {
    const first = await queue.getInvolvedQueues();

    expect(first.actualSelectedRows).toEqual(rows);
    jest.setSystemTime(new Date("2026-12-02T08:30:00.000Z"));

    const second = await queue.getInvolvedQueues();

    expect(second.actualSelectedRows).toEqual(rows.slice(1));
    expect(getRows).toHaveBeenCalledTimes(1);
});

test("legacy derived Redis entries cannot bypass source validation", async () => {
    await redis.set("involved_queues", JSON.stringify({ legacy: true }), {
        EX: 600,
    });
    await redis.set("html:latest", "outdated HTML", { EX: 600 });

    expect(await queue.getInvolvedQueues()).toHaveProperty(
        "actualSelectedRows",
        rows,
    );
    expect(await html.getHtmlContent()).toContain("<table");
    expect(getRows).toHaveBeenCalledTimes(1);
});

test("a missing tomorrow schedule cannot be hidden by a legacy tomorrow cache", async () => {
    getRows.mockResolvedValue({ rows, tomorrowRows: null });
    await redis.set(
        "involved_tommorow_queues",
        JSON.stringify({ legacy: true }),
        { EX: 600 },
    );

    await expect(queue.getInvolvedQueues(true)).rejects.toThrow("завтра");
});

test("the HTML highlight advances even when the source rows and stored isCurrent flags are unchanged", async () => {
    const first = await html.getHtmlContent();

    jest.setSystemTime(new Date("2026-12-02T08:30:00.000Z"));
    const second = await html.getHtmlContent();

    expect(second).not.toBe(first);
    expect(second).toMatch(/row-selected[^]*?time_current[^]*?>10:30–11:00/);
    expect(getRows).toHaveBeenCalledTimes(1);
});

test("an HTTP read does not consume the next SSE change notification", async () => {
    await html.init();
    jest.setSystemTime(new Date("2026-12-02T08:30:00.000Z"));
    await html.getHtmlContent();

    await expect(html.invalidateHtmlContent()).resolves.toMatchObject({
        status: true,
    });
    await expect(html.invalidateHtmlContent()).resolves.toMatchObject({
        status: false,
    });
});

test("a refreshed identical source table still publishes its newer fetch timestamp", async () => {
    const fullDay = [
        { time: "00:00-24:00", values: [{ content: "1.1", className: "off" }] },
    ];

    getRows.mockResolvedValue({ rows: fullDay, tomorrowRows: null });
    await html.init();
    const previous = await html.getHtmlView();

    jest.setSystemTime(Date.now() + 300_001);
    const update = await html.invalidateHtmlContent();

    expect(update.html).toBe(previous.html);
    expect(update.status).toBe(true);
    expect(update.fetchedAt).not.toBe(previous.fetchedAt);
});

test("cached derived results never replace an expired source snapshot after a collection failure", async () => {
    await queue.getInvolvedQueues();
    await html.init();
    await redis.set("involved_queues", JSON.stringify({ legacy: true }), {
        EX: 600,
    });
    await redis.set("html:latest", "outdated HTML", { EX: 600 });
    jest.setSystemTime(Date.now() + 300_001);
    const error = new Error("source unavailable");

    getRows.mockRejectedValue(error);

    const outcomes = await Promise.allSettled([
        queue.getInvolvedQueues(),
        html.getHtmlContent(),
    ]);

    for (const outcome of outcomes) {
        expect(outcome.status).toBe("rejected");
        expect(outcome.reason).toBe(error);
    }
});

test("a source revision change invalidates derived results even within the same interval", async () => {
    await queue.getInvolvedQueues();
    const firstHtml = await html.getHtmlContent();
    const active = JSON.parse(await redis.get("schedule:active:v1"));

    active.revision = "updated-version";
    active.snapshot.rows = rows.map((row) => ({
        ...row,
        values: [{ content: "1.1", className: "cell status on" }],
    }));
    await redis.set("schedule:active:v1", JSON.stringify(active), { EX: 300 });

    const content = await queue.getInvolvedQueues();

    expect(content.actualSelectedRows[0].values[0].className).toBe(
        "cell status on",
    );
    expect(await html.getHtmlContent()).not.toBe(firstHtml);
});

test("midnight changes both the page heading and SSE state even if the table is identical", async () => {
    jest.setSystemTime(new Date("2026-12-02T21:59:50.000Z"));
    const fullDay = [{ time: "00:00-24:00", isCurrent: true, values: [] }];

    getRows.mockResolvedValue({ rows: fullDay, tomorrowRows: null });
    await html.init();
    const previousTable = await html.getHtmlContent();

    jest.setSystemTime(new Date("2026-12-02T22:00:10.000Z"));

    const update = await html.invalidateHtmlContent();

    expect(update.status).toBe(true);
    expect(update.html).toBe(previousTable);
    expect(update.heading).toContain("03.12.2026");
    expect(getRows).toHaveBeenCalledTimes(2);
});

test("a queue result whose calculation crosses an interval boundary is rejected and the next request can recover", async () => {
    queue.getQueues.mockImplementationOnce(() => {
        jest.setSystemTime(new Date("2026-12-02T08:30:00.000Z"));

        return [{ code: "1.1" }];
    });

    await expect(queue.getInvolvedQueues()).rejects.toThrow(
        "Интервал графика изменился",
    );
    await expect(queue.getInvolvedQueues()).resolves.toMatchObject({
        actualSelectedRows: rows.slice(1),
    });
    expect(getRows).toHaveBeenCalledTimes(1);
});
