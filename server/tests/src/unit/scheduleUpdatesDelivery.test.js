import {
    afterAll,
    afterEach,
    beforeEach,
    expect,
    jest,
    test,
} from "@jest/globals";

import { recordDevScenario } from "../../helpers/recordDevScenario.js";
import { createRedisMock } from "../../helpers/createRedisMock.js";
import { getScheduleDate } from "../../../utils/scheduleTime.js";

const codes = ["2.1", "3.1", "3.2", "4.1"].map((code) => ({ code }));
const statusEnv = {
    STATUS_ENABLE: "on",
    STATUS_PROBABLY: "maybe",
    STATUS_POSSIBLE_OUTAGE: "item-possible-outage",
    STATUS_OFF: "off",
    STATUS_SURE_OFF: "extra",
};
const originalEnv = Object.fromEntries(
    Object.keys(statusEnv).map((key) => [key, process.env[key]]),
);
let redis,
    service,
    send,
    add,
    jobs,
    view,
    plan,
    handle,
    getSchedules,
    contextFor,
    assertCurrent;

jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {
        REDIS: redis,
        TELEGRAM_BOT: { sendMessage: send },
        NOTIFICATIONS: { add },
    },
}));
jest.unstable_mockModule("../../../service/index.js", () => ({
    notificationService: service,
    getScrapper: () => ({
        getScheduleView: async () => ({ ...view, observedAt: new Date() }),
        assertScheduleViewCurrent: assertCurrent,
    }),
}));
const time = (m) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function row(start, end, statuses) {
    return {
        time: `${time(start)}-${time(end)}`,
        values: codes.map((q, i) => ({
            content: q.code,
            className: statuses[i] ?? "on",
        })),
    };
}
function rows(statuses = ["off"], start = 600, end = 630) {
    return [row(0, start, []), row(start, end, statuses), row(end, 1440, [])];
}
function replace(rows) {
    view = {
        dateKey: getScheduleDate(),
        tomorrowDate: getScheduleDate(new Date(), 1),
        snapshot: { rows, tomorrowRows: null },
    };
}
const options = () => ({
    notificationFor: "user",
    userId: "42",
    timeBeforeNotify: 30,
    queues: codes,
});

async function schedule() {
    return getSchedules({ ...view, observedAt: new Date() }, codes)[0];
}
async function enqueue() {
    return plan(options(), [await schedule()]);
}
async function baseline() {
    return service.getScheduleBaseline(contextFor(options(), await schedule()));
}
async function flush({ allowFailure = false } = {}) {
    for (const entry of [...jobs.values()].filter((j) => !j.failed)) {
        try {
            await handle(entry);

            if (entry.opts.removeOnComplete) {
                jobs.delete(entry.id);
            }
        } catch (error) {
            entry.failed = true;

            if (!allowFailure) {
                throw error;
            }
        }
    }
}
async function initial(statuses = ["off"]) {
    replace(rows(statuses));
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
}
function advance() {
    jest.setSystemTime(Date.now() + 1000);
}

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers({ now: new Date("2026-12-04T07:45:00Z") });
    Object.assign(process.env, statusEnv);
    redis = createRedisMock();
    jobs = new Map();
    send = jest.fn().mockResolvedValue({ message_id: 1 });
    assertCurrent = jest.fn();
    add = jest.fn(async (data, opts) => {
        if (!jobs.has(opts.jobId)) {
            jobs.set(opts.jobId, { id: opts.jobId, data, opts });
        }

        return jobs.get(opts.jobId);
    });
    ({ notificationService: service } =
        await import("../../../service/notification/NotificationService.js"));
    jest.spyOn(service, "getCurrentRecipient").mockImplementation(
        async (fields) => ({
            notificationFor: fields.notification_for,
            userId: fields.user_id,
            groupId: fields.group_id,
            queues: codes,
            timeBeforeNotify: fields.time_before_notify,
        }),
    );
    ({ startTodoNotification: plan } =
        await import("../../../workers/utils/startTodoNotification.js"));
    ({ caseScheduleNotificationBatch: handle } =
        await import("../../../queues/cases/caseScheduleNotificationBatch.js"));
    ({ getNotificationSchedules: getSchedules } =
        await import("../../../workers/utils/getNotificationSchedules.js"));
    ({ scheduleContext: contextFor } =
        await import("../../../utils/notificationUpdates.js"));
    replace(rows());
});
afterEach(async () => {
    await recordDevScenario({
        name: expect.getState().currentTestName,
        send,
        redis,
    });
    jest.useRealTimers();
    jest.restoreAllMocks();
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

test("the first confirmed reminder seeds all selected queues, including green ones", async () => {
    await enqueue();
    expect(await baseline()).toBeNull();
    send.mockImplementationOnce(async () => {
        expect(await baseline()).toBeNull();

        return { message_id: 1 };
    });
    await flush();
    expect((await baseline()).queues["3.1"].graph).toEqual([
        { start: 0, end: 1440, status: "ENABLE" },
    ]);
});
test("unchanged source refreshes never resend an already confirmed graph", async () => {
    await initial();

    for (let i = 0; i < 3; i++) {
        advance();
        await enqueue();
        await flush();
    }

    expect(send).toHaveBeenCalledTimes(1);
});
test("possible outage sends an advance reminder and unchanged refreshes do not resend", async () => {
    await initial(["text-muted item-possible-outage"]);
    expect(send.mock.calls[0][1]).toContain("10:00–10:30  🟡 риск");
    expect(send.mock.calls[0][1]).toContain("🟡 Возможное отключение");
    expect((await baseline()).queues["2.1"].graph).toContainEqual({
        start: 600,
        end: 630,
        status: "POSSIBLE_OUTAGE",
    });
    advance();
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
});

test.each([
    {
        name: "to planned",
        before: "item-possible-outage",
        after: "off",
        text: "🟡 риск → 🔴 план",
    },
    {
        name: "from planned",
        before: "off",
        after: "item-possible-outage",
        text: "🔴 план → 🟡 риск",
    },
    {
        name: "to enabled",
        before: "item-possible-outage",
        after: "on",
        text: "🟡 риск → 🟢 свет",
    },
    {
        name: "from enabled",
        before: "on",
        after: "item-possible-outage",
        text: "🟢 свет → 🟡 риск",
    },
    {
        name: "to probably",
        before: "item-possible-outage",
        after: "maybe",
        text: "🟡 риск → 🟠 возможно",
    },
    {
        name: "from probably",
        before: "maybe",
        after: "item-possible-outage",
        text: "🟠 возможно → 🟡 риск",
    },
    {
        name: "to extra",
        before: "item-possible-outage",
        after: "extra",
        text: "🟡 риск → ⛔ доп.",
    },
    {
        name: "from extra",
        before: "extra",
        after: "item-possible-outage",
        text: "⛔ доп. → 🟡 риск",
    },
])(
    "possible outage transition $name sends only the changed segment",
    async ({ before, after, text }) => {
        await initial([before, "off"]);
        advance();
        replace(rows([after, "off"]));
        await enqueue();
        await flush();
        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[1][1]).toContain(`10:00–10:30: ${text}`);
        expect(send.mock.calls[1][1]).not.toContain("Очередь 3.1");
        expect(send.mock.calls[1][1]).not.toContain("00:00–10:00");
        advance();
        await enqueue();
        await flush();
        expect(send).toHaveBeenCalledTimes(2);
    },
);

test("OFF to SURE_OFF sends only the changed span with before and after", async () => {
    await initial();
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["extra"]),
        row(615, 630, ["off"]),
        row(630, 1440, []),
    ]);
    await enqueue();
    await flush();
    const text = send.mock.calls[1][1];

    expect(text).toContain("10:00–10:15: 🔴 план → ⛔ доп.");
    expect(text).not.toContain("10:15–10:30");
    expect(text).not.toContain("00:00–10:00");
    expect(text).toMatch(/<b>10:00–10:15:/);
});
test("A to B to A produces two changes rather than suppressing the return to A", async () => {
    await initial(["maybe"]);
    advance();
    replace(rows(["off"]));
    await enqueue();
    await flush();
    advance();
    replace(rows(["maybe"]));
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2][1]).toContain("план → 🟠 возможно");
});
test("a formerly green queue reports a new segment outside the reminder window", async () => {
    await initial();
    advance();
    replace([
        row(0, 600, []),
        row(600, 630, ["off"]),
        row(630, 720, []),
        row(720, 750, ["on", "off"]),
        row(750, 1440, []),
    ]);
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][1]).toContain("12:00–12:30: 🟢 свет → 🔴 план");
    jest.setSystemTime(new Date("2026-12-04T09:45:00Z"));
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
});
test("cancellation is sent even when there are no future outage events", async () => {
    await initial();
    advance();
    replace(rows(["on"]));
    await enqueue();
    await flush();
    expect(send.mock.calls[1][1]).toContain("план → 🟢 свет");
});
test("a time shift reports its added and cancelled spans without unchanged overlap", async () => {
    await initial();
    advance();
    replace(rows(["off"], 615, 645));
    await enqueue();
    await flush();
    const text = send.mock.calls[1][1];

    expect(text).toContain("10:00–10:15");
    expect(text).toContain("10:30–10:45");
    expect(text).not.toContain("10:15–10:30");
});
test("four changed queues form batches of three and one", async () => {
    await initial();
    advance();
    replace(rows(["extra", "off", "off", "off"]));
    await enqueue();
    expect(
        [...jobs.values()]
            .map((j) => j.data.currentFields.operations.length)
            .sort(),
    ).toEqual([1, 3]);
    await flush();
    expect(send).toHaveBeenCalledTimes(3);
});
test("the sender refreshes a queued B and sends the latest C relative to confirmed A", async () => {
    await initial();
    advance();
    replace(rows(["maybe"]));
    await enqueue();
    advance();
    replace(rows(["extra"]));
    await flush();
    expect(send.mock.calls[1][1]).toContain("план → ⛔ доп.");
    expect(send.mock.calls[1][1]).not.toContain("Электроснабжение возможно");
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
});
test("a cancelled pending change does not block a later recurrence of that change", async () => {
    await initial();
    advance();
    replace(rows(["maybe"]));
    await enqueue();
    advance();
    replace(rows(["off"]));
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    advance();
    replace(rows(["maybe"]));
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
});
test("an unknown change does not advance the baseline or repeat automatically", async () => {
    await initial();
    advance();
    replace(rows(["maybe"]));
    send.mockRejectedValueOnce(new Error("lost response"));
    await enqueue();
    await flush({ allowFailure: true });
    expect(
        (await baseline()).queues["2.1"].graph.find((x) => x.start === 600)
            .status,
    ).toBe("OFF");
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    advance();
    replace(rows(["extra"]));
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2][1]).toContain("план → ⛔ доп.");
});

test("elapsed changed segments do not retry an unknown delivery", async () => {
    await initial();
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    send.mockRejectedValueOnce(new Error("lost response"));
    await enqueue();
    await flush({ allowFailure: true });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][1]).toContain("10:00–10:15");
    expect(send.mock.calls[1][1]).toContain("10:30–10:45");
    jest.setSystemTime(new Date("2026-12-04T08:16:00Z"));
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    // A real new source change still sends only its remaining changed span.
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 630, ["off"]),
        row(630, 645, ["extra"]),
        row(645, 1440, []),
    ]);
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2][1]).toContain("10:30–10:45");
    expect(send.mock.calls[2][1]).not.toContain("10:00–10:15");
});

test("a delayed batch keeps its identity when a changed segment expires", async () => {
    await initial();
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    await enqueue();
    const operation = [...jobs.values()][0].data.currentFields.operations[0];

    jest.setSystemTime(new Date("2026-12-04T08:16:00Z"));
    await flush();
    expect(await service.getDeliveryState(operation)).toMatchObject({
        eventId: operation.id,
        status: "sent",
    });
    expect(send.mock.calls[1][1]).toContain("10:30–10:45");
    expect(send.mock.calls[1][1]).not.toContain("10:00–10:15");
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
});

test.each(["sending", "sent", "unknown", "rejected"])(
    "prior %s cutoff-based reservations still suppress sends",
    async (status) => {
        await initial();
        advance();
        replace([
            row(0, 600, []),
            row(600, 615, ["maybe"]),
            row(615, 645, ["off"]),
            row(645, 1440, []),
        ]);
        jest.setSystemTime(new Date("2026-12-04T08:16:00Z"));
        const { notificationHash } =
            await import("../../../utils/notificationUpdates.js");
        const { compareGraphs } =
            await import("../../../utils/scheduleComparison.js");
        const sc = await schedule(),
            context = contextFor(options(), sc),
            before = (await baseline()).queues["2.1"];
        const changes = compareGraphs(before.graph, sc.graphs["2.1"], 616);
        const digest = notificationHash([
            2,
            context.stateKey,
            "2.1",
            before.version,
            changes,
        ]);

        await redis.set(
            `notification:delivery:v2:${digest}`,
            JSON.stringify({
                schemaVersion: 1,
                eventId: `change-v2-${digest}`,
                status,
            }),
        );
        await enqueue();
        await flush();
        expect(send).toHaveBeenCalledTimes(1);
        jest.setSystemTime(new Date("2026-12-04T08:20:00Z"));
        await enqueue();
        await flush();
        expect(send).toHaveBeenCalledTimes(1);
        expect(redis.mGet).toHaveBeenCalled();
    },
);

test("a corrupt prior change reservation prevents any external attempt", async () => {
    await initial();
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    jest.setSystemTime(new Date("2026-12-04T08:16:00Z"));
    redis.mGet.mockResolvedValueOnce([
        JSON.stringify({
            schemaVersion: 1,
            eventId: "different-operation",
            status: "unknown",
        }),
    ]);
    await expect(enqueue()).rejects.toThrow(
        "Invalid notification delivery state",
    );
    expect(send).toHaveBeenCalledTimes(1);
});

test("a prior tail reservation does not suppress a new future change before it", async () => {
    await initial();
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    jest.setSystemTime(new Date("2026-12-04T08:16:00Z"));
    const { notificationHash } =
        await import("../../../utils/notificationUpdates.js");
    const { compareGraphs } =
        await import("../../../utils/scheduleComparison.js");
    const sc = await schedule(),
        context = contextFor(options(), sc),
        before = (await baseline()).queues["2.1"];
    const changes = compareGraphs(before.graph, sc.graphs["2.1"], 616);
    const digest = notificationHash([
        2,
        context.stateKey,
        "2.1",
        before.version,
        changes,
    ]);

    await redis.set(
        `notification:delivery:v2:${digest}`,
        JSON.stringify({
            schemaVersion: 1,
            eventId: `change-v2-${digest}`,
            status: "unknown",
        }),
    );
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 620, ["off"]),
        row(620, 625, ["extra"]),
        row(625, 645, ["off"]),
        row(645, 1440, []),
    ]);
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][1]).toContain("10:20–10:25: 🔴 план → ⛔ доп.");
    expect(send.mock.calls[1][1]).not.toContain("10:00–10:15");
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
});
test("overlapping handlers share logical operation reservations", async () => {
    await enqueue();
    const entry = [...jobs.values()][0];

    await Promise.all([handle(entry), handle(entry)]);
    expect(send).toHaveBeenCalledTimes(1);
});
test("atomic baseline merges preserve independent queues and reject older overwrites", async () => {
    const sc = await schedule(),
        context = contextFor(options(), sc);

    await service.commitScheduleBaseline(context, [], true);
    const op = (code, id, status, beforeVersion = null) => ({
        code,
        id,
        beforeVersion,
        graph: [{ start: 0, end: 1440, status }],
        announcedIds: [],
    });

    await Promise.all([
        service.commitScheduleBaseline(
            { ...context, observedAt: Date.now() + 10 },
            [op("2.1", "new-A", "OFF")],
        ),
        service.commitScheduleBaseline(
            { ...context, observedAt: Date.now() + 20 },
            [op("3.1", "new-B", "SURE_OFF")],
        ),
    ]);
    await service.commitScheduleBaseline(
        { ...context, observedAt: Date.now() },
        [op("3.1", "old-B", "PROBABLY")],
    );
    const current = await baseline();

    expect(current.queues["2.1"].version).toBe("new-A");
    expect(current.queues["3.1"].version).toBe("new-B");
});
test("a multi-part failure commits only fully confirmed queues", async () => {
    await initial();
    advance();
    const dense = [];

    for (let minute = 0; minute < 1440; minute++) {
        dense.push(
            row(
                minute,
                minute + 1,
                minute >= 600
                    ? [
                          minute % 2 ? "extra" : "off",
                          minute % 2 ? "extra" : "off",
                          minute % 2 ? "extra" : "off",
                      ]
                    : [],
            ),
        );
    }

    replace(dense);
    send.mockResolvedValueOnce({ message_id: 2 }).mockRejectedValueOnce(
        new Error("part timeout"),
    );
    await enqueue();
    await flush({ allowFailure: true });
    const current = await baseline();

    expect(current.queues["2.1"].graph).toHaveLength(3);
    expect(current.queues["3.1"].graph.length).toBeGreaterThan(3);
    const calls = send.mock.calls.length;

    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(calls);
    jest.setSystemTime(new Date("2026-12-04T08:11:00Z"));
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(calls);
});
test("a confirmed message with baseline write failure is not resent", async () => {
    await initial();
    advance();
    replace(rows(["maybe"]));
    jest.spyOn(service, "commitScheduleBaseline").mockRejectedValueOnce(
        new Error("baseline write failed"),
    );
    await enqueue();
    await flush({ allowFailure: true });
    expect(
        (await baseline()).queues["2.1"].graph.find((x) => x.start === 600)
            .status,
    ).toBe("OFF");
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
});
test("a baseline read failure prevents any Telegram request", async () => {
    redis.get.mockRejectedValueOnce(new Error("baseline read failed"));
    await expect(enqueue()).rejects.toThrow("baseline read failed");
    expect(send).not.toHaveBeenCalled();
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
});
test("a rejected batch preserves baseline and is not retried", async () => {
    await initial();
    advance();
    replace(rows(["maybe"]));
    send.mockRejectedValueOnce(
        Object.assign(new Error("forbidden"), {
            code: "ETELEGRAM",
            response: { body: { ok: false, error_code: 403 } },
        }),
    );
    await enqueue();
    await flush({ allowFailure: true });
    expect(
        (await baseline()).queues["2.1"].graph.find((x) => x.start === 600)
            .status,
    ).toBe("OFF");
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
});

test.each(["unknown", "sending", "rejected"])(
    "past-only source edits keep a %s change reserved",
    async (status) => {
        await initial();
        advance();
        replace([
            row(0, 600, []),
            row(600, 615, ["maybe"]),
            row(615, 645, ["off"]),
            row(645, 1440, []),
        ]);
        const error =
            status === "rejected"
                ? Object.assign(new Error("forbidden"), {
                      code: "ETELEGRAM",
                      response: { body: { ok: false, error_code: 403 } },
                  })
                : new Error("lost response");

        send.mockRejectedValueOnce(error);

        if (status === "sending") {
            jest.spyOn(service, "finishDelivery").mockRejectedValueOnce(
                new Error("state write failed"),
            );
        }

        await enqueue();
        await flush({ allowFailure: true });
        expect(send).toHaveBeenCalledTimes(2);
        const original = [...jobs.values()].find((job) => job.failed).data
            .currentFields.operations[0];

        expect(await service.getDeliveryState(original)).toMatchObject({
            status,
        });
        jest.setSystemTime(new Date("2026-12-04T08:16:00Z"));
        const { compareGraphs } =
            await import("../../../utils/scheduleComparison.js");

        for (const pastStatus of ["extra", "off", "on", "maybe"]) {
            const previous = await schedule();

            advance();
            replace([
                row(0, 600, []),
                row(600, 615, [pastStatus]),
                row(615, 645, ["off"]),
                row(645, 1440, []),
            ]);
            expect(
                compareGraphs(
                    previous.graphs["2.1"],
                    (await schedule()).graphs["2.1"],
                    616,
                ),
            ).toEqual([]);
            await enqueue();
            await flush();
            expect(send).toHaveBeenCalledTimes(2);
        }

        expect(
            (await baseline()).queues["2.1"].graph.find(
                (segment) => segment.start === 600,
            ).status,
        ).toBe("OFF");
        advance();
        replace([
            row(0, 600, []),
            row(600, 615, ["extra"]),
            row(615, 630, ["off"]),
            row(630, 645, ["extra"]),
            row(645, 1440, []),
        ]);
        await enqueue();
        await flush();
        expect(send).toHaveBeenCalledTimes(3);
        expect(send.mock.calls[2][1]).toContain(
            "10:30–10:45: 🟢 свет → ⛔ доп.",
        );
        expect(send.mock.calls[2][1]).not.toContain("10:00–10:15");
    },
);

test("a future edit before a reserved tail remains deliverable", async () => {
    await initial();
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    send.mockRejectedValueOnce(new Error("lost response"));
    await enqueue();
    await flush({ allowFailure: true });
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["extra"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2][1]).toContain("10:00–10:15: 🔴 план → ⛔ доп.");
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(4);
    expect(send.mock.calls[3][1]).toContain("доп. → 🟠 возможно");
});

test("overlapping past variants share one atomic remaining-change reservation", async () => {
    await initial();
    jest.setSystemTime(new Date("2026-12-04T08:16:00Z"));
    const { notificationOperations } =
        await import("../../../utils/notificationUpdates.js");
    const current = await baseline();
    const operation = async (past) => {
        replace([
            row(0, 600, []),
            row(600, 615, [past]),
            row(615, 645, ["off"]),
            row(645, 1440, []),
        ]);

        return notificationOperations(
            service,
            options(),
            await schedule(),
            current,
        ).operations[0];
    };
    const first = await operation("maybe"),
        second = await operation("extra");
    const accepted = await Promise.all([
        service.beginDelivery(first),
        service.beginDelivery(second),
    ]);

    expect(accepted.filter(Boolean)).toHaveLength(1);
    const owner = accepted[0] ? first : second;

    await service.finishDelivery(owner, "unknown");
    expect(await service.getDeliveryState(first)).toMatchObject({
        status: "unknown",
    });
    expect(await service.getDeliveryState(second)).toMatchObject({
        status: "unknown",
    });
    expect(send).toHaveBeenCalledTimes(1);
});

test("an exact old receipt acquires guards before later past-only edits", async () => {
    await initial();
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    const { notificationOperations } =
        await import("../../../utils/notificationUpdates.js");
    const event = notificationOperations(
        service,
        options(),
        await schedule(),
        await baseline(),
    ).operations[0];

    await redis.set(
        event.stateKey,
        JSON.stringify({
            schemaVersion: 1,
            eventId: event.id,
            status: "unknown",
        }),
    );
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    jest.setSystemTime(new Date("2026-12-04T08:16:00Z"));
    replace([
        row(0, 600, []),
        row(600, 615, ["extra"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
});

test("a missing reference source prevents an external attempt", async () => {
    await initial();
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    send.mockRejectedValueOnce(new Error("lost response"));
    await enqueue();
    await flush({ allowFailure: true });
    const original = [...jobs.values()].find((job) => job.failed).data
        .currentFields.operations[0];

    await redis.del(original.stateKey);
    jest.setSystemTime(new Date("2026-12-04T08:16:00Z"));
    replace([
        row(0, 600, []),
        row(600, 615, ["extra"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    await expect(enqueue()).rejects.toThrow(
        "Missing notification delivery source",
    );
    expect(send).toHaveBeenCalledTimes(2);
});

test("a reservation write failure prevents any new Telegram request", async () => {
    await initial();
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 645, ["off"]),
        row(645, 1440, []),
    ]);
    await enqueue();
    redis.eval.mockRejectedValueOnce(new Error("reservation write failed"));
    await flush({ allowFailure: true });
    expect(send).toHaveBeenCalledTimes(1);
});

test("merging past segments into an active change does not repeat its future part", async () => {
    replace(rows(["off"], 600, 645));
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    advance();
    replace([
        row(0, 600, []),
        row(600, 615, ["maybe"]),
        row(615, 630, ["off"]),
        row(630, 645, ["maybe"]),
        row(645, 1440, []),
    ]);
    send.mockRejectedValueOnce(new Error("lost response"));
    await enqueue();
    await flush({ allowFailure: true });
    jest.setSystemTime(new Date("2026-12-04T08:31:00Z"));
    const previous = await schedule();

    replace([row(0, 600, []), row(600, 645, ["maybe"]), row(645, 1440, [])]);
    const { compareGraphs } =
        await import("../../../utils/scheduleComparison.js");

    expect(
        compareGraphs(
            previous.graphs["2.1"],
            (await schedule()).graphs["2.1"],
            631,
        ),
    ).toEqual([]);
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    advance();
    replace([row(0, 600, []), row(600, 660, ["maybe"]), row(660, 1440, [])]);
    await enqueue();
    await flush();
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2][1]).toContain("10:45–11:00");
});
