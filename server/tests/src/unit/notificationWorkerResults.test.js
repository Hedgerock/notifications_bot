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
