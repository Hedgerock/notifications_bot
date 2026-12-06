import {
    afterAll,
    afterEach,
    beforeEach,
    expect,
    jest,
    test,
} from "@jest/globals";

import { recordDevScenario } from "../../helpers/recordDevScenario.js";
import { getScheduleDate } from "../../../utils/scheduleTime.js";

const getScheduleView = jest.fn();
const assertCurrent = jest.fn();
const getUsers = jest.fn();
const addJob = jest.fn();
const codes = [{ code: "2.1" }, { code: "3.1" }];
const statusEnv = {
    STATUS_ENABLE: "on",
    STATUS_PROBABLY: "maybe",
    STATUS_OFF: "off",
    STATUS_SURE_OFF: "sure",
};
const previousEnv = Object.fromEntries(
    Object.keys(statusEnv).map((key) => [key, process.env[key]]),
);
let notificationService;
let run;
let view;

jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { NOTIFICATIONS: { add: addJob } },
}));
jest.unstable_mockModule("../../../service/index.js", () => ({
    notificationService,
    getScrapper: () => ({
        getScheduleView,
        assertScheduleViewCurrent: assertCurrent,
    }),
    getQueue: () => ({ getQueues: () => codes }),
    userService: { getAllSubscribedUsers: getUsers },
}));

function row(time, first = "off", second = "on") {
    return {
        time,
        values: codes.map((queue, i) => ({
            content: queue.code,
            className: i ? second : first,
        })),
    };
}
function user(lead = 30, extra = {}) {
    return {
        social_media_id: "42",
        is_muted: false,
        time: { time_value_minutes: lead },
        queues: [codes[0]],
        groups: [],
        ...extra,
    };
}
function setup(instant, rows, tomorrowRows = null) {
    jest.setSystemTime(new Date(instant));
    view = {
        dateKey: getScheduleDate(),
        tomorrowDate: getScheduleDate(new Date(), 1),
        snapshot: { rows, tomorrowRows },
    };
    getScheduleView.mockResolvedValue(view);
}

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers();
    Object.assign(process.env, statusEnv);
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    assertCurrent.mockReset();
    getScheduleView.mockReset();
    getUsers.mockReset().mockResolvedValue([user()]);
    addJob.mockReset().mockResolvedValue({});
    ({ notificationService } =
        await import("../../../service/notification/NotificationService.js"));
    jest.spyOn(notificationService, "getScheduleBaseline").mockResolvedValue(
        null,
    );
    jest.spyOn(notificationService, "commitScheduleBaseline").mockResolvedValue(
        1,
    );
    jest.spyOn(notificationService, "getDeliveryState").mockResolvedValue(null);
    jest.spyOn(notificationService, "isLegacyEventSent").mockResolvedValue(
        false,
    );
    ({ scheduleNotificationsWorker: run } =
        await import("../../../workers/scheduleNotificationsWorker.js"));
    setup("2026-12-03T07:45:00Z", [row("10:00-10:30")]);
});
afterEach(async () => {
    await recordDevScenario({
        name: expect.getState().currentTestName,
        queued: addJob.mock.calls,
    });
    jest.useRealTimers();
    jest.restoreAllMocks();
});
afterAll(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
        if (value === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = value;
        }
    }
});

test("six successive passes all reach subscribers without a global counter", async () => {
    for (let i = 0; i < 6; i++) {
        await run();
    }

    expect(getUsers).toHaveBeenCalledTimes(6);
    expect(getScheduleView).toHaveBeenCalledTimes(6);
    expect(addJob).toHaveBeenCalledTimes(6);
    expect(
        new Set(addJob.mock.calls.map(([, options]) => options.jobId)).size,
    ).toBe(1);
});
test.each([15, 30, 45, 60, 75, 90, 105, 120])(
    "supports the configured %i-minute boundary",
    async (lead) => {
        getUsers.mockResolvedValue([user(lead)]);
        jest.setSystemTime(Date.parse("2026-12-03T08:00:00Z") - lead * 60_000);
        await run();
        expect(addJob).toHaveBeenCalledTimes(1);
        expect(addJob.mock.calls[0][0].currentFields.time_before_notify).toBe(
            lead,
        );
    },
);
test("does not open a subscriber window one millisecond early", async () => {
    getUsers.mockResolvedValue([user(15)]);
    jest.setSystemTime(new Date("2026-12-03T07:44:59.999Z"));
    await run();
    expect(addJob).not.toHaveBeenCalled();
});
test.each(["2026-12-03T08:00:00Z", "2026-12-03T08:01:00Z"])(
    "does not catch up after the event starts (%s)",
    async (now) => {
        jest.setSystemTime(new Date(now));
        await run();
        expect(addJob).not.toHaveBeenCalled();
    },
);
test("can still plan during the last millisecond before the start", async () => {
    jest.setSystemTime(new Date("2026-12-03T07:59:59.999Z"));
    await run();
    expect(addJob).toHaveBeenCalledTimes(1);
});
test("a skipped tick can be recovered while the subscriber window remains open", async () => {
    getUsers.mockResolvedValue([user(15)]);
    jest.setSystemTime(new Date("2026-12-03T07:40:00Z"));
    await run();
    expect(addJob).not.toHaveBeenCalled();
    jest.setSystemTime(new Date("2026-12-03T07:52:30Z"));
    await run();
    expect(addJob).toHaveBeenCalledTimes(1);
});
test("full rows retain the original start of an ongoing contiguous outage", async () => {
    setup("2026-12-03T08:15:00Z", [
        row("09:30-10:00"),
        row("10:00-10:30"),
        row("10:30-11:00"),
    ]);
    await run();
    expect(addJob).not.toHaveBeenCalled();
    expect(getUsers).toHaveBeenCalledTimes(1);
});
test.each([
    { rows: [] },
    { rows: [row("10:00-10:30", "on")] },
    { rows: [row("13:00-13:30")] },
])(
    "still scans subscribers to detect graph cancellations",
    async ({ rows }) => {
        setup("2026-12-03T07:45:00Z", rows);
        await run();
        expect(getUsers).toHaveBeenCalledTimes(1);
    },
);
test("uses one snapshot and independent personal/group queues, mute, and leads", async () => {
    setup("2026-12-03T21:50:00Z", [], [row("00:10-00:30", "on", "off")]);
    getUsers.mockResolvedValue([
        user(120, {
            is_muted: true,
            groups: [
                {
                    group_id: "-100",
                    is_muted: false,
                    time: { time_value_minutes: 30 },
                    groupQueues: [codes[1]],
                },
                {
                    group_id: "-101",
                    is_muted: false,
                    time: { time_value_minutes: 15 },
                    groupQueues: [codes[1]],
                },
                {
                    group_id: "-102",
                    is_muted: true,
                    time: { time_value_minutes: 120 },
                    groupQueues: [codes[1]],
                },
            ],
        }),
    ]);
    await run();
    expect(getScheduleView).toHaveBeenCalledTimes(1);
    expect(addJob).toHaveBeenCalledTimes(1);
    expect(addJob.mock.calls[0][0]).toMatchObject({
        notificationsAbout: "activeQueues",
        currentFields: {
            notification_for: "group",
            user_id: "42",
            group_id: "-100",
            time_before_notify: 30,
            schedule_date: "2026-12-04",
            queues_data: [{ code: "3.1", content: { time: "00:10-00:30" } }],
        },
    });
});
test("today and tomorrow are separate jobs with calendar dates across New Year", async () => {
    setup("2026-12-31T21:40:00Z", [row("23:55-00:00")], [row("00:10-00:30")]);
    await run();
    expect(
        addJob.mock.calls.map(([job]) => job.currentFields.schedule_date),
    ).toEqual(["2026-12-31", "2027-01-01"]);
    expect(addJob.mock.calls.every(([, options]) => options.delay === 0)).toBe(
        true,
    );
});
test("a missing tomorrow table still permits today's planning", async () => {
    await run();
    expect(addJob).toHaveBeenCalledTimes(1);
    expect(addJob.mock.calls[0][0].currentFields.schedule_date).toBe(
        "2026-12-03",
    );
});
test("the nearest eligible block is selected even if source blocks are out of order", async () => {
    setup("2026-12-03T07:40:00Z", [row("10:20-10:30"), row("10:00-10:10")]);
    getUsers.mockResolvedValue([user(60)]);
    await run();
    expect(
        addJob.mock.calls[0][0].currentFields.queues_data[0].content.time,
    ).toBe("10:00-10:10");
});
test("an existing delivery mark still suppresses enqueueing", async () => {
    notificationService.getDeliveryState.mockResolvedValue({ status: "sent" });
    await run();
    expect(addJob).not.toHaveBeenCalled();
});
test("does not enqueue an interval that starts during the Redis lookup", async () => {
    notificationService.getDeliveryState.mockImplementationOnce(async () => {
        jest.setSystemTime(new Date("2026-12-03T08:00:00Z"));

        return null;
    });
    await run();
    expect(addJob).not.toHaveBeenCalled();
});
test("a stale view aborts enqueueing and a subsequent pass can recover", async () => {
    assertCurrent
        .mockImplementationOnce(() => {})
        .mockImplementationOnce(() => {
            throw new Error("stale view");
        });
    await expect(run()).rejects.toThrow("stale view");
    expect(addJob).not.toHaveBeenCalled();
    await run();
    expect(addJob).toHaveBeenCalledTimes(1);
});
test("source errors propagate and are not replaced with a saved snapshot", async () => {
    getScheduleView.mockRejectedValueOnce(new Error("source unavailable"));
    await expect(run()).rejects.toThrow("source unavailable");
    expect(getUsers).not.toHaveBeenCalled();
});
test("incomplete selected cells reject the pass instead of planning a partial graph", async () => {
    view.snapshot.tomorrowRows = [{ time: "00:10-00:30", values: [] }];
    await expect(run()).rejects.toThrow(TypeError);
    expect(addJob).not.toHaveBeenCalled();
});
test("subscriber pagination preserves a following page and muted recipients", async () => {
    getUsers
        .mockResolvedValueOnce(
            Array.from({ length: 100 }, () => user(30, { is_muted: true })),
        )
        .mockResolvedValueOnce([user(30)]);
    await run();
    expect(getUsers.mock.calls).toEqual([
        [0, 100],
        [100, 100],
    ]);
    expect(addJob).toHaveBeenCalledTimes(1);
});
test.each([
    ["2024-03-31T00:30:00Z", "04:30-05:00", 60, 1],
    ["2024-10-27T00:30:00Z", "04:30-05:00", 60, 0],
    ["2024-10-27T00:30:00Z", "04:30-05:00", 120, 1],
    ["2024-10-27T00:45:00Z", "03:30-04:00", 120, 0],
])(
    "uses real elapsed time through DST (%s / %s / %i)",
    async (now, range, lead, jobs) => {
        setup(now, [row(range)]);
        getUsers.mockResolvedValue([user(lead)]);
        await run();
        expect(addJob).toHaveBeenCalledTimes(jobs);
    },
);
test("nonexistent local starts are skipped and logged once for shared queue intervals", async () => {
    setup("2024-03-31T00:30:00Z", [row("03:30-04:00", "off", "off")]);
    await run();
    expect(addJob).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledTimes(1);
});
