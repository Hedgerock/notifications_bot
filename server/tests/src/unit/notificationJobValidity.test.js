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

const codes = [{ code: "2.1" }, { code: "3.1" }];
const selectors = {
    STATUS_ENABLE: "on",
    STATUS_PROBABLY: "maybe",
    STATUS_OFF: "off",
    STATUS_SURE_OFF: "extra",
};
const previous = Object.fromEntries(
    Object.keys(selectors).map((key) => [key, process.env[key]]),
);
let redis,
    models,
    send,
    add,
    jobs,
    service,
    plan,
    handle,
    legacy,
    getSchedules,
    rows,
    user,
    group,
    parent,
    source,
    delivery;

jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {
        REDIS: redis,
        ORM_ENTITIES: models,
        TELEGRAM_BOT: { sendMessage: send },
        NOTIFICATIONS: { add },
    },
}));
jest.unstable_mockModule("../../../service/index.js", () => ({
    notificationService: service,
    getScrapper: () => ({
        getScheduleView: source,
        assertScheduleViewCurrent: () => {},
    }),
}));
const hh = (m) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const row = (start, end, a = "on", b = "on") => ({
    time: `${hh(start)}-${hh(end)}`,
    values: codes.map((q, i) => ({ content: q.code, className: i ? b : a })),
});
const standard = (a = "off", b = "on") => [
    row(0, 600),
    row(600, 630, a, b),
    row(630, 1440),
];
const view = () => ({
    dateKey: getScheduleDate(),
    tomorrowDate: getScheduleDate(new Date(), 1),
    observedAt: new Date(),
    snapshot: { rows, tomorrowRows: null },
});
const options = (extra = {}) => ({
    notificationFor: "user",
    userId: "42",
    queues: codes,
    timeBeforeNotify: 30,
    ...extra,
});

async function enqueue(extra = {}) {
    await plan(options(extra), getSchedules(view(), codes));

    return [...jobs.values()].at(-1);
}
async function run(job) {
    delivery = await handle(job);
    jobs.delete(job.id);

    return delivery;
}
function deliveryKeys() {
    return redis.set.mock.calls.filter(
        ([key]) =>
            key.startsWith("notification:delivery:") ||
            key.startsWith("notification:changes:"),
    );
}

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers({ now: new Date("2026-12-04T07:45:00Z") });
    Object.assign(process.env, selectors);
    redis = createRedisMock();
    send = jest.fn().mockResolvedValue({ message_id: 7 });
    jobs = new Map();
    delivery = undefined;
    user = {
        social_media_id: "42",
        is_subscriber: true,
        is_muted: false,
        queues: codes,
        time: { time_value_minutes: 30 },
    };
    group = {
        group_id: "-100",
        user_id: "42",
        is_subscriber: true,
        is_muted: false,
        groupQueues: codes,
        time: { time_value_minutes: 30 },
    };
    parent = { is_subscriber: true };
    models = {
        User: {
            findOne: jest.fn(async (query) =>
                query.attributes ? parent : user,
            ),
        },
        Group: { findOne: jest.fn(async () => group) },
        Queue: {},
        TimeBeforeNotification: {},
    };
    source = jest.fn(async () => view());
    rows = standard();
    add = jest.fn(async (data, opts) => {
        if (!jobs.has(opts.jobId)) {
            jobs.set(opts.jobId, { id: opts.jobId, data, opts });
        }

        return jobs.get(opts.jobId);
    });
    ({ notificationService: service } =
        await import("../../../service/notification/NotificationService.js"));
    ({ startTodoNotification: plan } =
        await import("../../../workers/utils/startTodoNotification.js"));
    ({ caseScheduleNotificationBatch: handle } =
        await import("../../../queues/cases/caseScheduleNotificationBatch.js"));
    ({ caseActiveQueuesFunction: legacy } =
        await import("../../../queues/cases/caseActiveQueuesFunction.js"));
    ({ getNotificationSchedules: getSchedules } =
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

test.each(["missing", "unsubscribed", "muted"])(
    "a queued personal reminder skips a %s recipient without reserving delivery",
    async (state) => {
        const job = await enqueue();

        if (state === "missing") {
            user = null;
        } else {
            user[state === "muted" ? "is_muted" : "is_subscriber"] =
                state === "muted";
        }

        expect(await run(job)).toMatchObject({
            status: "obsolete",
            reason: "recipient_inactive",
        });
        expect(send).not.toHaveBeenCalled();
        expect(deliveryKeys()).toHaveLength(0);
    },
);

test("restoring a subscription inside the window leaves the skipped event deliverable", async () => {
    const first = await enqueue();

    user.is_subscriber = false;
    await run(first);
    user.is_subscriber = true;
    const second = await enqueue();

    expect(second.id).toBe(first.id);
    await run(second);
    expect(send).toHaveBeenCalledTimes(1);
    expect(delivery.status).toBe("sent");
});

test("only queues still selected at processing are included in an old batch", async () => {
    rows = standard("off", "off");
    const job = await enqueue();

    user.queues = [codes[1]];
    await run(job);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]).toContain("Очередь 3.1");
    expect(send.mock.calls[0][1]).not.toContain("Очередь 2.1");
    expect(delivery.queues).toEqual(["3.1"]);
});

test("newly selected queues wait for their own job instead of extending an old batch", async () => {
    rows = standard("off", "off");
    user.queues = [codes[0]];
    const job = await enqueue({ queues: [codes[0]] });

    user.queues = codes;
    await run(job);
    expect(send.mock.calls[0][1]).not.toContain("Очередь 3.1");
    const next = await enqueue();

    await run(next);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][1]).toContain("Очередь 3.1");
});

test("a changed selection can make an old batch obsolete without a delivery mark", async () => {
    const job = await enqueue({ queues: [codes[0]] });

    user.queues = [codes[1]];
    expect(await run(job)).toMatchObject({
        status: "obsolete",
        reason: "queues_changed",
    });
    expect(send).not.toHaveBeenCalled();
    expect(deliveryKeys()).toHaveLength(0);
});

test("the current lead can postpone a queued reminder until its new window opens", async () => {
    const job = await enqueue();

    user.time.time_value_minutes = 10;
    expect(await run(job)).toMatchObject({ status: "obsolete" });
    expect(deliveryKeys()).toHaveLength(0);
    jest.setSystemTime(new Date("2026-12-04T07:51:00Z"));
    const next = await enqueue({ timeBeforeNotify: 10 });

    await run(next);
    expect(send).toHaveBeenCalledTimes(1);
});

test("settings changed while reading the source are checked after that read", async () => {
    const job = await enqueue();

    source.mockImplementationOnce(async () => {
        user.is_muted = true;

        return view();
    });
    await run(job);
    expect(send).not.toHaveBeenCalled();
    expect(deliveryKeys()).toHaveLength(0);
});

test("a mute change during Redis reads is checked again before reservation", async () => {
    const job = await enqueue(),
        read = service.getDeliveryState.bind(service);

    jest.spyOn(service, "getDeliveryState").mockImplementationOnce(
        async (op) => {
            user.is_muted = true;

            return read(op);
        },
    );
    expect(await run(job)).toMatchObject({
        status: "obsolete",
        reason: "settings_changed",
    });
    expect(send).not.toHaveBeenCalled();
    expect(deliveryKeys()).toHaveLength(0);
});

test("a settings database failure at the last admission check leaves no attempt", async () => {
    const job = await enqueue();

    models.User.findOne
        .mockResolvedValueOnce(user)
        .mockRejectedValueOnce(new Error("database unavailable"));
    await expect(handle(job)).rejects.toThrow("database unavailable");
    expect(send).not.toHaveBeenCalled();
    expect(deliveryKeys()).toHaveLength(0);
});

test.each(["missing", "unsubscribed", "muted", "unlinked"])(
    "a queued group reminder skips a %s group target",
    async (state) => {
        const job = await enqueue({
            notificationFor: "group",
            groupId: "-100",
        });

        if (state === "missing") {
            group = null;
        } else if (state === "unlinked") {
            parent = null;
        } else {
            group[state === "muted" ? "is_muted" : "is_subscriber"] =
                state === "muted";
        }

        expect(await run(job)).toMatchObject({
            status: "obsolete",
            reason: "recipient_inactive",
        });
        expect(send).not.toHaveBeenCalled();
        expect(deliveryKeys()).toHaveLength(0);
    },
);

test("a group uses its current link and settings without inheriting personal mute", async () => {
    const job = await enqueue({ notificationFor: "group", groupId: "-100" });

    user.is_muted = true;
    group.user_id = "99";
    group.time.time_value_minutes = 15;
    await run(job);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe("-100");
    expect(models.User.findOne).toHaveBeenCalledWith({
        where: { social_media_id: "99" },
        attributes: ["is_subscriber"],
    });
});

test("an unsubscribed linked account blocks its queued group reminder", async () => {
    const job = await enqueue({ notificationFor: "group", groupId: "-100" });

    parent.is_subscriber = false;
    await run(job);
    expect(send).not.toHaveBeenCalled();
    expect(deliveryKeys()).toHaveLength(0);
});

test.each(["database", "invalid_time", "missing_queues"])(
    "a %s settings error fails closed instead of using job settings",
    async (kind) => {
        const job = await enqueue();

        if (kind === "database") {
            models.User.findOne.mockRejectedValueOnce(
                new Error("database unavailable"),
            );
        }

        if (kind === "invalid_time") {
            user.time = null;
        }

        if (kind === "missing_queues") {
            delete user.queues;
        }

        await expect(handle(job)).rejects.toThrow();
        expect(send).not.toHaveBeenCalled();
        expect(deliveryKeys()).toHaveLength(0);
    },
);

test("recipient reads use the current database each time and the established associations", async () => {
    const fields = { notification_for: "user", user_id: "42" };

    expect(await service.getCurrentRecipient(fields)).toMatchObject({
        timeBeforeNotify: 30,
        queues: codes,
    });
    user.time.time_value_minutes = 15;
    expect(await service.getCurrentRecipient(fields)).toMatchObject({
        timeBeforeNotify: 15,
    });
    expect(models.User.findOne).toHaveBeenCalledTimes(2);
    expect(models.User.findOne.mock.calls[0][0]).toEqual({
        where: { social_media_id: "42" },
        include: [
            { model: models.Queue, as: "queues" },
            { model: models.TimeBeforeNotification, as: "time" },
        ],
    });
    await service.getCurrentRecipient({
        notification_for: "group",
        group_id: "-100",
        user_id: "99",
    });
    expect(models.Group.findOne.mock.calls[0][0]).toEqual({
        where: { group_id: "-100" },
        include: [
            { model: models.Queue, as: "groupQueues" },
            { model: models.TimeBeforeNotification, as: "time" },
        ],
    });
});

test("a reminder that expires during a Redis read is not reserved or sent", async () => {
    const job = await enqueue(),
        read = service.getDeliveryState.bind(service);

    jest.spyOn(service, "getDeliveryState").mockImplementationOnce(
        async (op) => {
            jest.setSystemTime(new Date("2026-12-04T08:00:00Z"));

            return read(op);
        },
    );
    expect(await run(job)).toMatchObject({
        status: "obsolete",
        reason: "expired_before_send",
    });
    expect(send).not.toHaveBeenCalled();
    expect(deliveryKeys()).toHaveLength(0);
});

test("a reminder that expires during reservation is recorded as unsent preflight work", async () => {
    const job = await enqueue(),
        begin = service.beginDelivery.bind(service);

    jest.spyOn(service, "beginDelivery").mockImplementationOnce(async (op) => {
        const result = await begin(op);

        jest.setSystemTime(new Date("2026-12-04T08:00:00Z"));

        return result;
    });
    expect(await run(job)).toMatchObject({
        status: "obsolete",
        reason: "expired_before_send",
    });
    expect(send).not.toHaveBeenCalled();
    expect(
        await service.getDeliveryState(job.data.currentFields.operations[0]),
    ).toMatchObject({
        status: "rejected",
        source: "preflight",
        reason: "expired_before_send",
    });
});

test("expiration of one reserved queue does not discard another valid queue in the batch", async () => {
    jest.setSystemTime(new Date("2026-12-04T07:55:00Z"));
    rows = [
        row(0, 600),
        row(600, 620, "off"),
        row(620, 630, "off", "off"),
        row(630, 650, "on", "off"),
        row(650, 1440),
    ];
    const job = await enqueue(),
        begin = service.beginDelivery.bind(service);

    jest.spyOn(service, "beginDelivery").mockImplementationOnce(async (op) => {
        const result = await begin(op);

        jest.setSystemTime(new Date("2026-12-04T08:00:00Z"));

        return result;
    });
    await run(job);
    expect(delivery).toMatchObject({
        status: "sent",
        queues: ["3.1"],
        expiredCodes: ["2.1"],
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]).not.toContain("Очередь 2.1");
});

test("a reserved change renders only the segments still remaining after Redis waits", async () => {
    rows = [row(0, 600), row(600, 645, "off"), row(645, 1440)];
    await run(await enqueue());
    rows = [
        row(0, 600),
        row(600, 615, "extra"),
        row(615, 630, "off"),
        row(630, 645, "extra"),
        row(645, 1440),
    ];
    const job = await enqueue(),
        begin = service.beginDelivery.bind(service);

    jest.spyOn(service, "beginDelivery").mockImplementationOnce(async (op) => {
        const result = await begin(op);

        jest.setSystemTime(new Date("2026-12-04T08:16:00Z"));

        return result;
    });
    await run(job);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][1]).toContain("10:30–10:45");
    expect(send.mock.calls[1][1]).not.toContain("10:00–10:15");
});

test("a fully expired change is not sent and does not advance its confirmed graph", async () => {
    await run(await enqueue());
    const initial = await service.getCurrentRecipient({
        notification_for: "user",
        user_id: "42",
    });

    rows = standard("extra");
    const job = await enqueue(),
        begin = service.beginDelivery.bind(service);

    jest.spyOn(service, "beginDelivery").mockImplementationOnce(async (op) => {
        const result = await begin(op);

        jest.setSystemTime(new Date("2026-12-04T08:30:00Z"));

        return result;
    });
    await run(job);
    expect(send).toHaveBeenCalledTimes(1);
    expect(delivery.status).toBe("obsolete");
    const { scheduleContext } =
        await import("../../../utils/notificationUpdates.js");
    const context = scheduleContext(initial, getSchedules(view(), codes)[0]);

    expect(
        (await service.getScheduleBaseline(context)).queues["2.1"].graph.find(
            (segment) => segment.start === 600,
        ).status,
    ).toBe("OFF");
});

test("a dated legacy job also respects current selection, mute, lead and event time", async () => {
    const fields = {
        notification_for: "user",
        user_id: "42",
        schedule_date: "2026-12-04",
        time_before_notify: 120,
        queues_data: [
            {
                code: "2.1",
                content: { time: "10:00-10:30", value: ["🔴 10:00-10:30"] },
            },
        ],
    };
    const job = { data: { currentFields: fields } };

    user.is_muted = true;
    await legacy(job);
    expect(send).not.toHaveBeenCalled();
    user.is_muted = false;
    user.queues = [codes[1]];
    await legacy(job);
    expect(send).not.toHaveBeenCalled();
    user.queues = codes;
    user.time.time_value_minutes = 10;
    await legacy(job);
    expect(send).not.toHaveBeenCalled();
    user.time.time_value_minutes = 30;
    await legacy(job);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]).toContain("~15 минут");
});

test.each(["countdown", "expired"])(
    "legacy reservation waits recheck the %s before calling Telegram",
    async (mode) => {
        const fields = {
            notification_for: "user",
            user_id: "42",
            schedule_date: "2026-12-04",
            time_before_notify: 120,
            queues_data: [
                {
                    code: "2.1",
                    content: { time: "10:00-10:30", value: ["🔴 10:00-10:30"] },
                },
            ],
        };
        const begin = service.beginDelivery.bind(service);

        jest.spyOn(service, "beginDelivery").mockImplementationOnce(
            async (event) => {
                const result = await begin(event);

                jest.setSystemTime(
                    new Date(
                        mode === "expired"
                            ? "2026-12-04T08:00:00Z"
                            : "2026-12-04T07:50:00Z",
                    ),
                );

                return result;
            },
        );
        const result = await legacy({ data: { currentFields: fields } });

        if (mode === "expired") {
            expect(send).not.toHaveBeenCalled();
            expect(result[0].status).toBe("obsolete");
        } else {
            expect(send).toHaveBeenCalledTimes(1);
            expect(send.mock.calls[0][1]).toContain("~10 минут");
        }
    },
);
