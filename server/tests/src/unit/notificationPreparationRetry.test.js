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
import { getScheduleDate } from "../../../utils/scheduleTime.js";
import {
    isTransientPreparationError,
    notificationJobOptions,
    runNotificationJob,
} from "../../../utils/notificationRetry.js";
import { ScheduleViewChangedError } from "../../../utils/ScheduleViewChangedError.js";

const require = createRequire(import.meta.url);
const { Job } = require("bull");
const backoffs = require("bull/lib/backoffs.js");
const redisErrors = require("redis");
const codes = [{ code: "2.1" }];
const selectors = {
    STATUS_ENABLE: "on",
    STATUS_PROBABLY: "maybe",
    STATUS_OFF: "off",
    STATUS_SURE_OFF: "extra",
};
const previous = Object.fromEntries(
    Object.keys(selectors).map((key) => [key, process.env[key]]),
);
const networkError = (code = "ECONNRESET") =>
    Object.assign(new Error("Temporary dependency failure"), { code });
let redis,
    models,
    send,
    source,
    service,
    plan,
    getSchedules,
    processor,
    user,
    jobs,
    durable,
    delivery,
    activeJob;
const queue = { add: jest.fn(), process: jest.fn(), on: jest.fn() };

jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {
        REDIS: redis,
        ORM_ENTITIES: models,
        TELEGRAM_BOT: { sendMessage: send },
        NOTIFICATIONS: queue,
    },
}));
jest.unstable_mockModule("../../../service/index.js", () => ({
    notificationService: service,
    getScrapper: () => ({
        getScheduleView: source,
        assertScheduleViewCurrent: () => {},
    }),
}));

const rows = [
    { time: "00:00-10:00", values: [{ content: "2.1", className: "on" }] },
    { time: "10:00-10:30", values: [{ content: "2.1", className: "off" }] },
    { time: "10:30-24:00", values: [{ content: "2.1", className: "on" }] },
];
const view = () => ({
    dateKey: getScheduleDate(),
    tomorrowDate: getScheduleDate(new Date(), 1),
    observedAt: new Date(),
    snapshot: { rows, tomorrowRows: null },
});
const options = () => ({
    notificationFor: "user",
    userId: "42",
    queues: codes,
    timeBeforeNotify: 30,
});

function makeJob(data, opts) {
    const job = new Job({ toKey: (key) => `test:${key}` }, data, opts);

    job.id = opts.jobId;
    job.update = jest.fn(async (next) => {
        durable = structuredClone(next);
    });
    jest.spyOn(job, "discard");

    return job;
}

async function enqueue() {
    await plan(options(), getSchedules(view(), codes));

    return [...jobs.values()].at(-1);
}

/** Controlled Bull adapter; real processor, handlers, service and Job.discard. */
async function run(job) {
    const delays = [];
    let executions = 0;

    for (;;) {
        activeJob = job;
        jobs.set(job.id, job);
        executions++;
        const observed = processor(job).then(
            (result) => ({ ok: true, result }),
            (error) => ({ ok: false, error }),
        );

        await jest.runAllTimersAsync();
        const outcome = await observed;

        if (outcome.ok) {
            delivery = {
                status: "completed",
                executions,
                delays,
                result: outcome.result,
                guard: durable.notificationRetryGuard,
            };
            jobs.delete(job.id);

            return outcome.result;
        }

        job.attemptsMade++;
        const retry =
            job.attemptsMade < job.opts.attempts && !job.isDiscarded();

        if (!retry) {
            delivery = {
                status: "failed",
                executions,
                delays,
                attemptsMade: job.attemptsMade,
                discarded: Boolean(job.isDiscarded()),
                guard: durable.notificationRetryGuard,
                errorCode: outcome.error.code ?? null,
            };

            throw outcome.error;
        }

        const delay = backoffs.calculate(
            job.opts.backoff,
            job.attemptsMade,
            {},
            outcome.error,
        );

        delays.push(delay);
        await jest.advanceTimersByTimeAsync(delay);
        const next = makeJob(structuredClone(durable), job.opts);

        next.attemptsMade = job.attemptsMade;
        job = next;
    }
}

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers({ now: new Date("2026-12-04T07:45:00Z") });
    Object.assign(process.env, selectors);
    redis = createRedisMock();
    jobs = new Map();
    delivery = undefined;
    durable = undefined;
    queue.process.mockReset();
    queue.on.mockReset();
    queue.add.mockReset().mockImplementation(async (data, opts) => {
        if (!jobs.has(opts.jobId)) {
            durable = structuredClone(data);
            jobs.set(opts.jobId, makeJob(data, opts));
        }

        return jobs.get(opts.jobId);
    });
    user = {
        social_media_id: "42",
        is_subscriber: true,
        is_muted: false,
        queues: codes,
        time: { time_value_minutes: 30 },
    };
    models = {
        User: { findOne: jest.fn(async () => user) },
        Group: {},
        Queue: {},
        TimeBeforeNotification: {},
    };
    source = jest.fn(async () => view());
    send = jest.fn(async () => {
        expect(durable.notificationRetryGuard).toEqual({
            schemaVersion: 1,
            phase: "reservation_started",
        });

        return { message_id: 7 };
    });
    ({ notificationService: service } =
        await import("../../../service/notification/NotificationService.js"));
    ({ startTodoNotification: plan } =
        await import("../../../workers/utils/startTodoNotification.js"));
    ({ getNotificationSchedules: getSchedules } =
        await import("../../../workers/utils/getNotificationSchedules.js"));
    const begin = service.beginDelivery.bind(service);

    jest.spyOn(service, "beginDelivery").mockImplementation((...args) => {
        expect(durable.notificationRetryGuard?.phase).toBe(
            "reservation_started",
        );
        expect(activeJob.update).toHaveBeenCalledTimes(1);

        return begin(...args);
    });
    const { startNotificationWorker } =
        await import("../../../queues/notifications.js");

    startNotificationWorker();
    processor = queue.process.mock.calls[0][0];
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

test("preparation retry recovers a source timeout before any reservation", async () => {
    const job = await enqueue();

    source.mockRejectedValueOnce(
        Object.assign(new Error("Source timeout"), { name: "TimeoutError" }),
    );
    expect(await run(job)).toMatchObject({ status: "sent" });
    expect(delivery).toMatchObject({ executions: 2, delays: [5_000] });
    expect(source).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(1);
});

test.each(["database", "redis"])(
    "preparation retry recovers a %s connection failure",
    async (dependency) => {
        const job = await enqueue();

        if (dependency === "database") {
            models.User.findOne.mockRejectedValueOnce(
                Object.assign(new Error("Database unavailable"), {
                    original: { code: "08006" },
                }),
            );
        } else {
            redis.get.mockRejectedValueOnce(networkError());
        }

        expect(await run(job)).toMatchObject({ status: "sent" });
        expect(delivery.executions).toBe(2);
        expect(send).toHaveBeenCalledTimes(1);
    },
);

test("preparation retry stops after three attempts and retains the failed ID", async () => {
    const job = await enqueue();
    const error = networkError();

    source.mockRejectedValue(error);
    await expect(run(job)).rejects.toBe(error);
    expect(delivery).toMatchObject({
        executions: 3,
        attemptsMade: 3,
        delays: [5_000, 15_000],
    });
    expect(source).toHaveBeenCalledTimes(3);
    expect(send).not.toHaveBeenCalled();
    expect(durable.notificationRetryGuard).toBeUndefined();
    expect(await enqueue()).toBe([...jobs.values()][0]);
    expect([...jobs.values()][0].attemptsMade).toBe(3);
    expect(jobs.size).toBe(1);
});

test("preparation retry renders a fresh interval instead of the queued one", async () => {
    const job = await enqueue();

    source
        .mockRejectedValueOnce(networkError())
        .mockImplementationOnce(async () => ({
            ...view(),
            snapshot: {
                rows: [
                    rows[0],
                    { ...rows[1], time: "10:00-11:00" },
                    { ...rows[2], time: "11:00-24:00" },
                ],
                tomorrowRows: null,
            },
        }));
    expect(await run(job)).toMatchObject({ status: "sent" });
    expect(delivery.executions).toBe(2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]).toContain("11:00");
    expect(send.mock.calls[0][1]).not.toContain("10:30");
});

test("preparation retry rechecks the current mute setting", async () => {
    const job = await enqueue();

    source.mockImplementationOnce(async () => {
        user.is_muted = true;

        throw networkError();
    });
    expect(await run(job)).toMatchObject({
        status: "obsolete",
        reason: "recipient_inactive",
    });
    expect(delivery.executions).toBe(2);
    expect(send).not.toHaveBeenCalled();
    expect(durable.notificationRetryGuard).toBeUndefined();
});

test("preparation retry skips a reminder whose window expired during backoff", async () => {
    const job = await enqueue();

    jest.setSystemTime(new Date("2026-12-04T07:59:57Z"));
    source.mockRejectedValueOnce(networkError());
    expect(await run(job)).toMatchObject({
        status: "obsolete",
        reason: "no_current_operation",
    });
    expect(delivery.executions).toBe(2);
    expect(send).not.toHaveBeenCalled();
    expect(service.beginDelivery).not.toHaveBeenCalled();
});

test("preparation retry never repeats an unknown Telegram attempt", async () => {
    const job = await enqueue();
    const error = networkError("ETIMEDOUT");

    send.mockRejectedValueOnce(error);
    await expect(run(job)).rejects.toBe(error);
    expect(delivery).toMatchObject({ executions: 1, discarded: true });
    expect(send).toHaveBeenCalledTimes(1);
    const state = await service.getDeliveryState(
        job.data.currentFields.operations[0],
    );

    expect(state.status).toBe("unknown");
});

test("preparation retry stops when a reservation acknowledgement is lost", async () => {
    const job = await enqueue();
    const begin = service.beginDelivery.getMockImplementation();
    const error = networkError("ETIMEDOUT");

    service.beginDelivery.mockImplementationOnce(async (...args) => {
        await begin(...args);

        throw error;
    });
    await expect(run(job)).rejects.toBe(error);
    expect(delivery).toMatchObject({ executions: 1, discarded: true });
    expect(send).not.toHaveBeenCalled();
    const state = await service.getDeliveryState(
        job.data.currentFields.operations[0],
    );

    expect(state.status).toBe("sending");
});

test("preparation retry stops when the checkpoint acknowledgement is lost", async () => {
    const job = await enqueue();
    const error = networkError("ETIMEDOUT");

    job.update.mockImplementationOnce(async (data) => {
        durable = structuredClone(data);

        throw error;
    });
    await expect(run(job)).rejects.toBe(error);
    expect(delivery).toMatchObject({ executions: 1, discarded: true });
    expect(service.beginDelivery).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
});

test("preparation retry checkpoints legacy suppression before recording it", async () => {
    const job = await enqueue();

    jest.spyOn(service, "isLegacyEventSent").mockResolvedValue(true);
    expect(await run(job)).toMatchObject({ status: "suppressed" });
    expect(job.update).toHaveBeenCalledTimes(1);
    expect(service.beginDelivery).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
});

test("preparation retry preserves the closed boundary after job reload", async () => {
    const job = await enqueue();
    const unknown = networkError("ETIMEDOUT");

    send.mockRejectedValueOnce(unknown);
    await expect(run(job)).rejects.toBe(unknown);
    await redis.del(job.data.currentFields.operations[0].stateKey);
    const reloaded = makeJob(structuredClone(durable), job.opts);

    reloaded.attemptsMade = 1;
    source.mockClear();
    await expect(run(reloaded)).rejects.toMatchObject({
        code: "NOTIFICATION_RETRY_BOUNDARY",
    });
    expect(delivery).toMatchObject({ executions: 1, discarded: true });
    expect(send).toHaveBeenCalledTimes(1);
    expect(source).not.toHaveBeenCalled();
});

test("preparation retry rechecks time after persisting the checkpoint", async () => {
    const job = await enqueue();

    job.update.mockImplementationOnce(async (data) => {
        durable = structuredClone(data);
        jest.setSystemTime(new Date("2026-12-04T08:00:00Z"));
    });
    expect(await run(job)).toMatchObject({
        status: "obsolete",
        reason: "expired_before_send",
    });
    expect(service.beginDelivery).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
});

test("preparation retry stops on the final settings read after checkpoint", async () => {
    const job = await enqueue();
    const error = networkError();

    models.User.findOne
        .mockResolvedValueOnce(user)
        .mockRejectedValueOnce(error);
    await expect(run(job)).rejects.toBe(error);
    expect(delivery).toMatchObject({ executions: 1, discarded: true });
    expect(service.beginDelivery).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
});

test.each(["commit", "finish"])(
    "preparation retry does not resend after a post-send %s failure",
    async (stage) => {
        const job = await enqueue();
        const error = networkError();

        if (stage === "commit") {
            jest.spyOn(service, "commitScheduleBaseline").mockRejectedValueOnce(
                error,
            );
        } else {
            jest.spyOn(service, "finishDelivery").mockRejectedValueOnce(error);
        }

        await expect(run(job)).rejects.toBe(error);
        expect(delivery).toMatchObject({ executions: 1, discarded: true });
        expect(send).toHaveBeenCalledTimes(1);
    },
);

test.each([new TypeError("Invalid settings"), new Error("Unknown failure")])(
    "preparation retry does not repeat unclassified failures: %s",
    async (error) => {
        const job = await enqueue();

        source.mockRejectedValueOnce(error);
        await expect(run(job)).rejects.toBe(error);
        expect(delivery).toMatchObject({ executions: 1, discarded: true });
        expect(send).not.toHaveBeenCalled();
    },
);

test("preparation retry does not enable retries for legacy or app-state jobs", async () => {
    for (const notificationsAbout of ["activeQueues", "appState"]) {
        const job = makeJob(
            { notificationsAbout, currentFields: {} },
            notificationJobOptions(`old-${notificationsAbout}`),
        );
        const error = networkError();

        await expect(
            runNotificationJob(job, async () => {
                throw error;
            }),
        ).rejects.toBe(error);
        expect(job.isDiscarded()).toBe(true);
        expect(job.update).not.toHaveBeenCalled();
    }
});

test.each([null, false, { schemaVersion: 99 }])(
    "preparation retry fails closed for an unrecognized stored guard: %s",
    async (marker) => {
        const job = await enqueue();
        const execute = jest.fn();

        job.data.notificationRetryGuard = marker;
        await expect(runNotificationJob(job, execute)).rejects.toMatchObject({
            code: "NOTIFICATION_RETRY_BOUNDARY",
        });
        expect(execute).not.toHaveBeenCalled();
        expect(job.isDiscarded()).toBe(true);
    },
);

test("preparation retry recognizes only structured transient causes", () => {
    expect(
        isTransientPreparationError(new ScheduleViewChangedError("stale")),
    ).toBe(true);
    expect(isTransientPreparationError({ cause: { code: "ECONNRESET" } })).toBe(
        true,
    );
    expect(isTransientPreparationError({ original: { code: "57P03" } })).toBe(
        true,
    );
    expect(isTransientPreparationError({ code: "28P01" })).toBe(false);
    expect(isTransientPreparationError(new Error("ECONNRESET in text"))).toBe(
        false,
    );
    expect(
        isTransientPreparationError({
            code: "ETELEGRAM",
            cause: { code: "ECONNRESET" },
            response: {
                body: { error_code: 429, parameters: { retry_after: 30 } },
            },
        }),
    ).toBe(false);
    const cyclic = {};

    cyclic.cause = cyclic;
    expect(isTransientPreparationError(cyclic)).toBe(false);
});

test("preparation retry recognizes real Redis errors without relying on Error.name", () => {
    for (const error of [
        new redisErrors.ConnectionTimeoutError(),
        new redisErrors.SocketTimeoutError(1_000),
        new redisErrors.SocketClosedUnexpectedlyError(),
        new redisErrors.ClientOfflineError(),
    ]) {
        expect(isTransientPreparationError(error)).toBe(true);
    }

    expect(
        isTransientPreparationError(new redisErrors.ClientClosedError()),
    ).toBe(false);
});
