import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

import { recordDevScenario } from "../../helpers/recordDevScenario.js";
import {
    createNotificationEvent,
    getNotificationQueueCodes,
} from "../../../utils/notificationEvent.js";
import { createRedisMock } from "../../helpers/createRedisMock.js";

let redis;
let notificationService;
let send;
let jobs;
let add;
let handle;
let plan;
const queue = {
    code: "2.1",
    content: { time: "10:00-10:30", value: ["🔴 10:00-10:30"] },
};

jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {
        REDIS: redis,
        TELEGRAM_BOT: { sendMessage: send },
        NOTIFICATIONS: { add },
    },
}));
jest.unstable_mockModule("../../../service/index.js", () => ({
    notificationService,
}));

function job(extra = {}, q = queue) {
    const fields = {
        notification_for: "user",
        user_id: "42",
        schedule_date: "2026-12-04",
        time_before_notify: 30,
        queues_data: [q],
        queue_codes: getNotificationQueueCodes(q),
        ...extra,
    };
    const event = createNotificationEvent(fields, q);

    return {
        data: {
            notificationsAbout: "activeQueues",
            currentFields: {
                ...fields,
                event_id: event.id,
                redis_key: event.stateKey,
            },
        },
    };
}
const eventOf = (j) =>
    createNotificationEvent(
        j.data.currentFields,
        j.data.currentFields.queues_data[0],
    );

function schedules(qs = [queue]) {
    return [
        {
            scheduleDate: "2026-12-04",
            observedAt: Date.now(),
            graphs: Object.fromEntries(
                qs.map((q) => [
                    q.code,
                    [{ start: 600, end: 630, status: "OFF" }],
                ]),
            ),
            events: Object.fromEntries(
                qs.map((q) => [
                    q.code,
                    [
                        {
                            startsAt: Date.parse("2026-12-04T08:00:00Z"),
                            content: q.content,
                        },
                    ],
                ]),
            ),
        },
    ];
}
const options = {
    notificationFor: "user",
    userId: "42",
    queues: [{ code: "2.1" }],
    timeBeforeNotify: 30,
};

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers({ now: new Date("2026-12-04T07:45:00Z") });
    jest.spyOn(console, "error").mockImplementation(() => {});
    redis = createRedisMock();
    send = jest.fn().mockResolvedValue({ message_id: 7 });
    jobs = new Map();
    add = jest.fn(async (data, opts) => {
        if (!jobs.has(opts.jobId)) {
            jobs.set(opts.jobId, { id: opts.jobId, data, opts });
        }

        return jobs.get(opts.jobId);
    });
    ({ notificationService } =
        await import("../../../service/notification/NotificationService.js"));
    jest.spyOn(notificationService, "getCurrentRecipient").mockImplementation(
        async (fields) => ({
            notificationFor: fields.notification_for,
            userId: fields.user_id,
            groupId: fields.group_id,
            queues: fields.queues_data.map((q) => ({ code: q.code })),
            timeBeforeNotify: 30,
        }),
    );
    ({ caseActiveQueuesFunction: handle } =
        await import("../../../queues/cases/caseActiveQueuesFunction.js"));
    ({ startTodoNotification: plan } =
        await import("../../../workers/utils/startTodoNotification.js"));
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

test("overlapping plans provide one stable Bull ID and one logical job", async () => {
    await Promise.all(
        Array.from({ length: 8 }, () => plan(options, schedules())),
    );
    expect(jobs.size).toBe(1);
    expect(new Set(add.mock.calls.map(([, opts]) => opts.jobId)).size).toBe(1);
    expect([...jobs.values()][0].opts).toMatchObject({
        attempts: 3,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: true,
        removeOnFail: false,
    });
});
test("an add acknowledgement lost after insertion does not introduce another ID", async () => {
    const insert = add.getMockImplementation();

    add.mockImplementationOnce(async (...args) => {
        await insert(...args);

        throw new Error("lost add reply");
    });
    await expect(plan(options, schedules())).rejects.toThrow("lost add reply");
    await plan(options, schedules());
    expect(jobs.size).toBe(1);
});
test("failure before insertion leaves the event available for the following pass", async () => {
    add.mockRejectedValueOnce(new Error("queue unavailable"));
    await expect(plan(options, schedules())).rejects.toThrow(
        "queue unavailable",
    );
    expect(jobs.size).toBe(0);
    await plan(options, schedules());
    expect(jobs.size).toBe(1);
});
test("several queues fit into one batch", async () => {
    const other = { ...queue, code: "3.1" };

    await plan(
        { ...options, queues: [queue, other] },
        schedules([queue, other]),
    );
    expect(jobs.size).toBe(1);
    expect([...jobs.values()][0].data.currentFields.operations).toHaveLength(2);
});
test("two group links and changing personal lead share the same event ID", async () => {
    await plan(
        { ...options, notificationFor: "group", groupId: "-100" },
        schedules(),
    );
    await plan(
        {
            ...options,
            notificationFor: "group",
            groupId: "-100",
            userId: "99",
            timeBeforeNotify: 60,
        },
        schedules(),
    );
    expect(jobs.size).toBe(1);
});
test.each(["sending", "sent", "unknown", "rejected"])(
    "recorded %s events are not enqueued again",
    async (status) => {
        const e = eventOf(job());

        await notificationService.beginDelivery(e);

        if (status !== "sending") {
            await notificationService.finishDelivery(e, status);
        }

        await plan(options, schedules());
        expect(add).not.toHaveBeenCalled();
    },
);
test("concurrent handlers make only one Telegram call", async () => {
    const j = job();

    await Promise.all([handle(j), handle(j), handle(j)]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(
        await notificationService.getDeliveryState(eventOf(j)),
    ).toMatchObject({
        status: "sent",
        telegramMessageId: 7,
    });
});
test("successful delivery is reserved before the call and survives handler replay", async () => {
    const j = job();

    send.mockImplementationOnce(async () => {
        expect(
            await notificationService.getDeliveryState(eventOf(j)),
        ).toMatchObject({
            status: "sending",
        });

        return { message_id: 8 };
    });
    await handle(j);
    await handle(j);
    expect(send).toHaveBeenCalledTimes(1);
    expect(redis.set.mock.calls[0][2]).toEqual({ NX: true });
    expect(redis.set.mock.calls[1][2]).toEqual({ XX: true });
});
test("a delivery-state read failure happens before any Telegram request and can recover", async () => {
    redis.get.mockRejectedValueOnce(new Error("Redis unavailable"));
    await expect(handle(job())).rejects.toThrow("Redis unavailable");
    expect(send).not.toHaveBeenCalled();
    await handle(job());
    expect(send).toHaveBeenCalledTimes(1);
});
test("a lost reservation reply does not turn into an automatic external retry", async () => {
    const reserve = redis.set.getMockImplementation();

    redis.set.mockImplementationOnce(async (...args) => {
        await reserve(...args);

        throw new Error("lost reservation reply");
    });
    await expect(handle(job())).rejects.toThrow("lost reservation reply");
    await handle(job());
    expect(send).not.toHaveBeenCalled();
});
test("success followed by a Redis write failure is not sent a second time", async () => {
    const set = redis.set.getMockImplementation();

    redis.set
        .mockImplementationOnce(set)
        .mockRejectedValueOnce(new Error("receipt write failed"));
    const j = job();

    await expect(handle(j)).rejects.toThrow("receipt write failed");
    expect(
        await notificationService.getDeliveryState(eventOf(j)),
    ).toMatchObject({
        status: "sending",
    });
    await handle(j);
    expect(send).toHaveBeenCalledTimes(1);
});
test("an ambiguous Telegram error is retained as unknown without resending", async () => {
    const failure = new Error("request timed out");

    send.mockRejectedValueOnce(failure);
    const j = job();

    await expect(handle(j)).rejects.toBe(failure);
    expect(
        await notificationService.getDeliveryState(eventOf(j)),
    ).toMatchObject({
        status: "unknown",
    });
    await handle(j);
    await plan(options, schedules());
    expect(send).toHaveBeenCalledTimes(1);
    expect(add).not.toHaveBeenCalled();
});
test("a second write failure preserves the original Telegram failure and suppresses replay", async () => {
    const failure = new Error("lost connection");

    send.mockRejectedValueOnce(failure);
    const set = redis.set.getMockImplementation();

    redis.set
        .mockImplementationOnce(set)
        .mockRejectedValueOnce(new Error("Redis write failed"));
    await expect(handle(job())).rejects.toBe(failure);
    await handle(job());
    expect(send).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledTimes(1);
});
test("an explicit Telegram rejection is distinct from an unknown result", async () => {
    const failure = Object.assign(new Error("forbidden"), {
        code: "ETELEGRAM",
        response: { body: { ok: false, error_code: 403 } },
    });

    send.mockRejectedValueOnce(failure);
    await expect(handle(job())).rejects.toBe(failure);
    expect(
        await notificationService.getDeliveryState(eventOf(job())),
    ).toMatchObject({
        status: "rejected",
        telegramErrorCode: 403,
    });
    await handle(job());
    expect(send).toHaveBeenCalledTimes(1);
});
test("preflight formatting failure does not reserve or call Telegram", async () => {
    const j = job();

    j.data.currentFields.queues_data[0] = {
        ...queue,
        content: {
            ...queue.content,
            get value() {
                throw new Error("bad content");
            },
        },
    };
    await expect(handle(j)).rejects.toThrow("bad content");
    expect(send).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
});
test("a corrupt event record is never treated as permission to send again", async () => {
    await redis.set(eventOf(job()).stateKey, "not-json");
    await expect(handle(job())).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
});
test("a mismatching stored job identity is rejected before a request", async () => {
    const j = job();

    j.data.currentFields.event_id = "wrong";
    await expect(handle(j)).rejects.toThrow("identity mismatch");
    expect(send).not.toHaveBeenCalled();
});
test("a combined R3 receipt also protects a changed single-queue selection", async () => {
    await redis.set("notified:42:2.1_10:00-10:30 3.1_10:00-10:30", Date.now(), {
        EX: 1800,
    });
    const j = job();

    await handle(j);
    expect(send).not.toHaveBeenCalled();
    expect(
        await notificationService.getDeliveryState(eventOf(j)),
    ).toMatchObject({
        status: "sent",
        source: "legacy",
    });
});
test("planning preserves a legacy receipt before it expires while a job might wait", async () => {
    await redis.set("notified:42:2.1_10:00-10:30", Date.now(), { EX: 900 });
    await plan(options, schedules());
    expect(add).not.toHaveBeenCalled();
    jest.setSystemTime(new Date("2026-12-04T08:01:00Z"));
    await handle(job());
    expect(send).not.toHaveBeenCalled();
    expect(
        await notificationService.getDeliveryState(eventOf(job())),
    ).toMatchObject({
        status: "sent",
        source: "legacy",
    });
});
test("the legacy scan is disabled after the maximum previous receipt lifetime", async () => {
    jest.setSystemTime(new Date("2026-12-04T09:46:00Z"));
    expect(await notificationService.isLegacyEventSent(eventOf(job()))).toBe(
        false,
    );
    expect(redis.scanIterator).not.toHaveBeenCalled();
});
test("a legacy group receipt from another link protects the same group", async () => {
    await redis.set("notified:99:-100:2.1_10:00-10:30", Date.now(), {
        EX: 1800,
    });
    await handle(job({ notification_for: "group", group_id: "-100" }));
    expect(send).not.toHaveBeenCalled();
});
test("another date's legacy receipt does not hide the current event", async () => {
    await redis.set("notified:42:2.1_10:00-10:30", Date.now() - 86_400_000, {
        EX: 1800,
    });
    await handle(job());
    expect(send).toHaveBeenCalledTimes(1);
});
test("a legacy receipt for another chat does not suppress a user", async () => {
    await redis.set("notified:42:-100:2.1_10:00-10:30", Date.now(), {
        EX: 1800,
    });
    await handle(job());
    expect(send).toHaveBeenCalledTimes(1);
});
test("dated R3 jobs are split and share event marks with modern jobs", async () => {
    const other = { ...queue, code: "3.1" };
    const legacy = {
        data: {
            currentFields: {
                ...job().data.currentFields,
                event_id: undefined,
                queues_data: [queue, other],
                redis_key: "old-key",
            },
        },
    };

    await handle(legacy);
    await handle(job());
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.every(([recipient]) => recipient === "42")).toBe(
        true,
    );
});
test("undated old jobs fail before sending rather than guessing the event date", async () => {
    const legacy = job();

    delete legacy.data.currentFields.event_id;
    delete legacy.data.currentFields.schedule_date;
    await expect(handle(legacy)).rejects.toThrow(TypeError);
    expect(send).not.toHaveBeenCalled();
});
