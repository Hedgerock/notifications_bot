import { createRequire } from "node:module";

import {
    afterAll,
    afterEach,
    beforeEach,
    expect,
    jest,
    test,
} from "@jest/globals";

import { createRedisMock } from "../../helpers/createRedisMock.js";
import { recordDevScenario } from "../../helpers/recordDevScenario.js";
import {
    notificationJobOptions,
    runNotificationJob,
} from "../../../utils/notificationRetry.js";
import {
    notificationPartReceipt,
    sendNotificationParts,
} from "../../../utils/notificationTelegramRetry.js";

const require = createRequire(import.meta.url);
const { Job } = require("bull");
const codes = [{ code: "2.1" }];
const selectors = {
    STATUS_ENABLE: "on",
    STATUS_PROBABLY: "maybe",
    STATUS_OFF: "off",
    STATUS_SURE_OFF: "extra",
    STATUS_POSSIBLE_OUTAGE: "possible",
};
const previous = Object.fromEntries(
    Object.keys(selectors).map((key) => [key, process.env[key]]),
);
const apiError = (code = 429, seconds = 2) =>
    Object.assign(new Error(`Telegram rejected ${code}`), {
        code: "ETELEGRAM",
        response: {
            body: {
                ok: false,
                error_code: code,
                parameters: { retry_after: seconds },
            },
        },
    });
let redis,
    service,
    send,
    source,
    target,
    handle,
    operationsFor,
    schedulesFor,
    durable,
    delivery;
const rows = () => [
    { time: "00:00-10:00", values: [{ content: "2.1", className: "on" }] },
    { time: "10:00-10:30", values: [{ content: "2.1", className: "off" }] },
    { time: "10:30-24:00", values: [{ content: "2.1", className: "on" }] },
];
const snapshot = (items = rows()) => ({
    dateKey: "2026-12-04",
    tomorrowDate: "2026-12-05",
    observedAt: new Date(),
    snapshot: { rows: items, tomorrowRows: null },
});

jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { REDIS: redis, TELEGRAM_BOT: { sendMessage: send } },
}));
jest.unstable_mockModule("../../../service/index.js", () => ({
    notificationService: service,
    getScrapper: () => ({
        getScheduleView: source,
        assertScheduleViewCurrent: () => {},
    }),
}));

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers({ now: new Date("2026-12-04T07:45:00Z") });
    Object.assign(process.env, selectors);
    redis = createRedisMock();
    send = jest.fn().mockResolvedValue({ message_id: 7 });
    source = jest.fn(async () => snapshot());
    target = {
        notificationFor: "user",
        userId: "42",
        queues: codes,
        timeBeforeNotify: 30,
    };
    durable = undefined;
    delivery = undefined;
    ({ notificationService: service } =
        await import("../../../service/notification/NotificationService.js"));
    jest.spyOn(service, "getCurrentRecipient").mockImplementation(
        async () => target,
    );
    ({ caseScheduleNotificationBatch: handle } =
        await import("../../../queues/cases/caseScheduleNotificationBatch.js"));
    ({ notificationOperations: operationsFor } =
        await import("../../../utils/notificationUpdates.js"));
    ({ getNotificationSchedules: schedulesFor } =
        await import("../../../workers/utils/getNotificationSchedules.js"));
});
afterEach(async () => {
    await recordDevScenario({
        name: expect.getState().currentTestName,
        send,
        redis,
        delivery,
    });
    jest.useRealTimers();
    jest.restoreAllMocks();
});
afterAll(() => {
    for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = value;
        }
    }
});

async function batch() {
    const schedule = schedulesFor(await source(), codes)[0];
    const prepared = operationsFor(service, target, schedule, null);
    const job = new Job(
        { toKey: (key) => `test:${key}` },
        {
            notificationsAbout: "activeQueues",
            currentFields: {
                user_id: "42",
                notification_for: "user",
                schedule_date: schedule.scheduleDate,
                time_before_notify: 30,
                operations: prepared.operations,
            },
        },
        notificationJobOptions("test-429"),
    );

    job.id = "test-429";
    job.update = jest.fn(async (data) => {
        durable = structuredClone(data);
    });
    jest.spyOn(job, "discard");

    return {
        job,
        operation: prepared.operations[0],
        context: prepared.context,
    };
}

async function execute(job) {
    const observed = runNotificationJob(job, (execution) =>
        handle(job, execution),
    ).then(
        (result) => ({ result }),
        (error) => ({ error }),
    );

    await jest.runAllTimersAsync();
    const outcome = await observed;

    delivery = {
        status: outcome.error ? "failed" : "completed",
        result: outcome.result,
        guard: durable?.notificationRetryGuard,
        discarded: Boolean(job.isDiscarded()),
        errorCode: outcome.error?.code ?? null,
    };

    return outcome;
}

test("Telegram 429 retries the rejected part after retry_after and confirms its graph", async () => {
    const { job, operation, context } = await batch();
    const times = [];

    send.mockImplementationOnce(async () => {
        times.push(Date.now());

        throw apiError();
    }).mockImplementationOnce(async () => {
        times.push(Date.now());

        return { message_id: 8 };
    });
    const outcome = await execute(job);

    expect(outcome.error).toBeUndefined();
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(2000);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    expect(outcome.result.deliveryParts).toEqual([
        {
            part: 1,
            status: "sent",
            attempts: 2,
            messageId: 8,
            delaysMs: [2000],
        },
    ]);
    expect(await service.getDeliveryState(operation)).toMatchObject({
        status: "sent",
        parts: [{ attempts: 2 }],
    });
    expect(await service.getScheduleBaseline(context)).not.toBeNull();
    expect(durable.notificationRetryGuard.phase).toBe("reservation_started");
    expect(job.discard).not.toHaveBeenCalled();
});

test("Telegram 429 has at most three external attempts and cannot reopen the Bull job", async () => {
    const { job, operation } = await batch();

    send.mockRejectedValue(apiError());
    const outcome = await execute(job);

    expect(outcome.error.code).toBe("ETELEGRAM");
    expect(send).toHaveBeenCalledTimes(3);
    expect(job.discard).toHaveBeenCalled();
    expect(await service.getDeliveryState(operation)).toMatchObject({
        status: "rejected",
        parts: [{ attempts: 3, retryStoppedReason: "attempts_exhausted" }],
    });
    const replay = new Job(
        { toKey: (key) => `test:${key}` },
        structuredClone(durable),
        job.opts,
    );
    const again = await runNotificationJob(replay, (execution) =>
        handle(replay, execution),
    ).catch((error) => error);

    expect(again.code).toBe("NOTIFICATION_RETRY_BOUNDARY");
    expect(send).toHaveBeenCalledTimes(3);
});

test("Telegram 429 cancels its repeat if the current recipient was muted", async () => {
    const { job, operation } = await batch();

    send.mockRejectedValueOnce(apiError());
    setTimeout(() => {
        target = null;
    }, 1000);
    await execute(job);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await service.getDeliveryState(operation)).toMatchObject({
        status: "rejected",
        parts: [{ retryStoppedReason: "settings_changed" }],
    });
});

test("Telegram 429 cancels its repeat if the source graph changed", async () => {
    const { job, operation, context } = await batch();

    send.mockRejectedValueOnce(apiError());
    setTimeout(() => {
        const changed = rows();

        changed[1].values[0].className = "maybe";
        source.mockResolvedValue(snapshot(changed));
    }, 1000);
    await execute(job);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await service.getScheduleBaseline(context)).toBeNull();
    expect(await service.getDeliveryState(operation)).toMatchObject({
        parts: [{ retryStoppedReason: "schedule_changed" }],
    });
});

test("Telegram 429 does not wait for a retry beyond the notification window", async () => {
    jest.setSystemTime(new Date("2026-12-04T07:59:59Z"));
    const { job, operation } = await batch();
    const before = Date.now();

    send.mockRejectedValueOnce(apiError());
    await execute(job);
    expect(Date.now()).toBe(before);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await service.getDeliveryState(operation)).toMatchObject({
        parts: [{ retryStoppedReason: "retry_window_closed" }],
    });
});

test("Telegram 429 keeps the closed boundary after a fresh source read fails", async () => {
    const { job, operation } = await batch();
    const failure = Object.assign(new Error("Source connection failed"), {
        code: "ECONNRESET",
    });

    send.mockRejectedValueOnce(apiError());
    setTimeout(() => source.mockRejectedValue(failure), 1000);
    const outcome = await execute(job);

    expect(outcome.error).toBe(failure);
    expect(send).toHaveBeenCalledTimes(1);
    expect(job.discard).toHaveBeenCalled();
    expect(await service.getDeliveryState(operation)).toMatchObject({
        status: "sending",
    });
});

test("Telegram 429 never overwrites an unknown state observed during the wait", async () => {
    const { job, operation } = await batch();

    send.mockRejectedValueOnce(apiError());
    setTimeout(async () => {
        await service.finishDelivery(operation, "unknown");
    }, 1000);
    const outcome = await execute(job);

    expect(outcome.error.code).toBe("NOTIFICATION_RETRY_STATE_CHANGED");
    expect(send).toHaveBeenCalledTimes(1);
    expect(await service.getDeliveryState(operation)).toMatchObject({
        status: "unknown",
    });
});

test.each(["lead", "queues"])(
    "Telegram 429 rechecks changed %s settings before repeating",
    async (field) => {
        const { job, operation } = await batch();

        send.mockRejectedValueOnce(apiError());
        setTimeout(() => {
            target =
                field === "lead"
                    ? { ...target, timeBeforeNotify: 60 }
                    : { ...target, queues: [] };
        }, 1000);
        await execute(job);
        expect(send).toHaveBeenCalledTimes(1);
        expect(await service.getDeliveryState(operation)).toMatchObject({
            parts: [{ retryStoppedReason: "settings_changed" }],
        });
    },
);

test("Telegram 429 rechecks time after the final recipient read", async () => {
    const { job, operation } = await batch();

    send.mockRejectedValueOnce(apiError());
    service.getCurrentRecipient.mockImplementation(async () => {
        if (send.mock.calls.length) {
            jest.setSystemTime(new Date("2026-12-04T08:00:00Z"));
        }

        return target;
    });
    await execute(job);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await service.getDeliveryState(operation)).toMatchObject({
        status: "rejected",
        parts: [{ retryStoppedReason: "schedule_changed" }],
    });
});

test.each([undefined, null, 0, -1, 1.5, "2", Number.MAX_SAFE_INTEGER])(
    "Telegram 429 does not retry an invalid or unrepresentable retry_after: %s",
    async (seconds) => {
        const { job, operation } = await batch();
        const error = apiError();

        error.response.body.parameters.retry_after = seconds;
        send.mockRejectedValue(error);
        await execute(job);
        expect(send).toHaveBeenCalledTimes(1);
        expect(await service.getDeliveryState(operation)).toMatchObject({
            status: "rejected",
            parts: [{ retryStoppedReason: "invalid_retry_after" }],
        });
    },
);

test.each([400, 401, 403, 500, 503])(
    "Telegram explicit %i is not an automatic send retry",
    async (code) => {
        const { job, operation } = await batch();

        send.mockRejectedValue(apiError(code));
        await execute(job);
        expect(send).toHaveBeenCalledTimes(1);
        expect(await service.getDeliveryState(operation)).toMatchObject({
            status: "rejected",
        });
    },
);

test("Telegram timeout remains unknown and never receives an automatic external retry", async () => {
    const { job, operation } = await batch();

    send.mockRejectedValue(
        Object.assign(new Error("Timeout"), { code: "ETIMEDOUT" }),
    );
    await execute(job);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await service.getDeliveryState(operation)).toMatchObject({
        status: "unknown",
        parts: [{ attempts: 1 }],
    });
});

test("Telegram multipart retry leaves the already sent prefix untouched", async () => {
    const parts = ["first", "second", "third"].map((text) => ({
        text,
        queueCodes: [text],
    }));

    send.mockResolvedValueOnce({ message_id: 1 })
        .mockRejectedValueOnce(apiError())
        .mockResolvedValue({ message_id: 2 });
    const pending = sendNotificationParts({ sendMessage: send }, "42", parts, {
        canWait: () => true,
        revalidate: async () => ({ allowed: true }),
    });

    await jest.runAllTimersAsync();
    const result = await pending;

    expect(send.mock.calls.map(([, text]) => text)).toEqual([
        "first",
        "second",
        "second",
        "third",
    ]);
    expect(result.firstError).toBeUndefined();
    delivery = { parts: result.results.map(notificationPartReceipt) };
    expect(delivery.parts.map((part) => part.attempts)).toEqual([1, 2, 1]);
});

test("Telegram exhausted 429 stops later parts without claiming they were attempted", async () => {
    const parts = ["first", "second", "third"].map((text) => ({
        text,
        queueCodes: [text],
    }));

    send.mockResolvedValueOnce({ message_id: 1 }).mockRejectedValue(apiError());
    const pending = sendNotificationParts({ sendMessage: send }, "42", parts, {
        canWait: () => true,
        revalidate: async () => ({ allowed: true }),
    });

    await jest.runAllTimersAsync();
    const result = await pending;

    expect(send.mock.calls.map(([, text]) => text)).toEqual([
        "first",
        "second",
        "second",
        "second",
    ]);
    delivery = { parts: result.results.map(notificationPartReceipt) };
    expect(delivery.parts).toMatchObject([
        { status: "sent", attempts: 1 },
        { status: "rejected", attempts: 3 },
        { status: "skipped", attempts: 0 },
    ]);
});

test("Telegram multipart delivery skips the tail when its window closes after a sent part", async () => {
    const time = (minute) =>
        `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
    const dense = [
        rows()[0],
        ...Array.from({ length: 840 }, (_, index) => ({
            time: `${time(600 + index)}-${time(601 + index)}`,
            values: [
                { content: "2.1", className: index % 2 ? "off" : "maybe" },
            ],
        })),
    ];

    source.mockResolvedValue(snapshot(dense));
    const { job, operation, context } = await batch();

    send.mockImplementationOnce(async () => {
        jest.setSystemTime(new Date("2026-12-04T08:00:00Z"));

        return { message_id: 1 };
    });
    const outcome = await execute(job);

    expect(send).toHaveBeenCalledTimes(1);
    expect(outcome.error).toBeUndefined();
    expect(outcome.result).toMatchObject({ status: "partial", sentParts: 1 });
    expect(outcome.result.parts).toBeGreaterThan(1);
    expect(
        outcome.result.deliveryParts
            .slice(1)
            .every((part) => part.status === "skipped" && part.attempts === 0),
    ).toBe(true);
    expect(await service.getScheduleBaseline(context)).toBeNull();
    expect(await service.getDeliveryState(operation)).toMatchObject({
        status: "unknown",
        sentParts: 1,
    });
});
