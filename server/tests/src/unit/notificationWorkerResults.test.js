import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

const active = jest.fn(),
    app = jest.fn(),
    queue = { process: jest.fn(), on: jest.fn() };

jest.unstable_mockModule("../../../queues/cases/index.js", () => ({
    caseActiveQueuesFunction: active,
    caseAppStateFunction: app,
}));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { NOTIFICATIONS: queue },
}));
let processor;

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers();
    queue.process.mockReset();
    queue.on.mockReset();
    active.mockReset();
    app.mockReset();
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const { startNotificationWorker } =
        await import("../../../queues/notifications.js");

    startNotificationWorker();
    processor = queue.process.mock.calls[0][0];
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

test.each(["sent", "obsolete"])(
    "the Bull processor preserves the %s execution result",
    async (status) => {
        const result = {
            status,
            reason: status === "obsolete" ? "recipient_inactive" : undefined,
        };

        active.mockResolvedValue(result);
        const pending = processor({
            data: { notificationsAbout: "activeQueues" },
        });

        await jest.runAllTimersAsync();
        await expect(pending).resolves.toBe(result);
    },
);

test("completion diagnostics include the reason a queued reminder was skipped", () => {
    const completed = queue.on.mock.calls.find(
        ([name]) => name === "completed",
    )[1];
    const result = { status: "obsolete", reason: "recipient_inactive" };

    completed({ id: "job-id" }, result);
    expect(console.log).toHaveBeenCalledWith(
        "Job completed:",
        "job-id",
        result,
    );
});

test("failure diagnostics distinguish a pending retry from a closed boundary", () => {
    const failed = queue.on.mock.calls.find(([name]) => name === "failed")[1];
    const error = Object.assign(new Error("Connection failed"), {
        code: "ECONNRESET",
    });
    const job = {
        id: "job-id",
        data: {
            notificationsAbout: "activeQueues",
            currentFields: { operations: [{ code: "2.1" }] },
        },
        opts: { attempts: 3 },
        attemptsMade: 1,
    };

    failed(job, error);
    expect(console.error).toHaveBeenLastCalledWith(
        "Job attempt failed:",
        "job-id",
        { attemptsMade: 1, maxAttempts: 3, retryPlanned: true },
        error,
    );
    job.data.notificationRetryGuard = {
        schemaVersion: 1,
        phase: "reservation_started",
    };
    failed(job, error);
    expect(console.error).toHaveBeenLastCalledWith(
        "Job attempt failed:",
        "job-id",
        { attemptsMade: 1, maxAttempts: 3, retryPlanned: false },
        error,
    );
});

test("stalled and queue error events have synchronous diagnostic handlers", () => {
    const stalled = queue.on.mock.calls.find(([name]) => name === "stalled")[1];
    const errorHandler = queue.on.mock.calls.find(
        ([name]) => name === "error",
    )[1];
    const error = new Error("Queue connection unavailable");

    expect(stalled({ id: "job-id" })).toBeUndefined();
    expect(console.warn).toHaveBeenCalledWith("Job stalled:", "job-id");
    expect(errorHandler(error)).toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(
        "Notification queue error:",
        error,
    );
});
