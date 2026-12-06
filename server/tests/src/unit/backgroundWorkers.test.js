import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

import { createBackgroundTask } from "../../../utils/createBackgroundTask.js";

const getScheduleView = jest.fn();
let redis;
let workers;

jest.unstable_mockModule("../../../service/index.js", () => ({
    getScrapper: () => ({ getScheduleView }),
    getQueue: () => ({ getQueues: () => [] }),
    sessionService: { getSessionKey: () => "session:*" },
    userService: {},
}));
jest.unstable_mockModule("../../../workers/utils/initSchedules.js", () => ({
    initSchedules: jest.fn(),
}));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { REDIS: redis },
}));

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "log").mockImplementation(() => {});
    getScheduleView.mockReset().mockResolvedValue({
        dateKey: "2026-12-03",
        tomorrowDate: "2026-12-04",
        snapshot: { rows: [], tomorrowRows: null },
    });
    redis = { scanIterator: jest.fn(() => (async function* () {})()) };
    const { scheduleNotificationsWorker } =
        await import("../../../workers/scheduleNotificationsWorker.js");
    const { sessionCleanerWorker } =
        await import("../../../workers/sessionCleanerWorker.js");

    workers = { scheduleNotificationsWorker, sessionCleanerWorker };
});
afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
});
test("importing workers does not start timers", () =>
    expect(jest.getTimerCount()).toBe(0));
test.each(["scheduleNotificationsWorker", "sessionCleanerWorker"])(
    "%s handles a dependency failure at the background boundary and can run again",
    async (name) => {
        const error = new Error("dependency unavailable");
        const failedCall =
            name === "scheduleNotificationsWorker"
                ? getScheduleView
                : redis.scanIterator;

        if (name === "scheduleNotificationsWorker") {
            getScheduleView.mockRejectedValueOnce(error);
        } else {
            redis.scanIterator.mockImplementationOnce(() =>
                (async function* () {
                    throw error;
                })(),
            );
        }

        const run = createBackgroundTask(name, workers[name]);

        await expect(run()).resolves.toBeUndefined();
        expect(console.error).toHaveBeenCalledWith(
            `Фоновая задача ${name} завершилась с ошибкой`,
            error,
        );
        await expect(run()).resolves.toBeUndefined();
        expect(failedCall).toHaveBeenCalledTimes(2);
        expect(console.error).toHaveBeenCalledTimes(1);
    },
);
