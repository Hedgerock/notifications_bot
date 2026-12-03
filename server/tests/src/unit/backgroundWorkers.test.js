import {afterEach, beforeEach, expect, jest, test} from "@jest/globals";
import {createBackgroundTask} from "../../../utils/createBackgroundTask.js";

const getContent = jest.fn();
const initSchedules = jest.fn();
const notificationService = {getResetScheduledValue: jest.fn(), getCounterForWork: jest.fn()};
let redis;
let workers;

jest.unstable_mockModule("../../../service/index.js", () => ({
    notificationService,
    getQueue: () => ({getQueues: () => [{code: "2.1"}]}),
    sessionService: {getSessionKey: () => "session:*"}
}));
jest.unstable_mockModule("../../../utils/index.js", () => ({minutesUntil: () => 60}));
jest.unstable_mockModule("../../../utils/telegramBotUtils/commands/utils/index.js", () => ({getCurrentContentForSpecificQueues: getContent}));
jest.unstable_mockModule("../../../workers/utils/index.js", () => ({initSchedules}));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({AppCoreConstants: {REDIS: redis}}));

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "log").mockImplementation(() => {});
    getContent.mockReset().mockResolvedValue({times: {}});
    initSchedules.mockReset().mockResolvedValue(undefined);
    notificationService.getResetScheduledValue.mockReset().mockResolvedValue(false);
    notificationService.getCounterForWork.mockReset().mockResolvedValue(0);
    redis = {scanIterator: jest.fn(() => (async function* () {})())};
    const {scheduleNotificationsWorker} = await import("../../../workers/scheduleNotificationsWorker.js");
    const {sessionCleanerWorker} = await import("../../../workers/sessionCleanerWorker.js");
    const {invalidateGlobalNotificationCounter} = await import("../../../workers/utils/invalidateGlobalNotificationCounter.js");
    workers = {scheduleNotificationsWorker, sessionCleanerWorker, invalidateGlobalNotificationCounter};
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks(); });

test("importing workers does not start a counter-reset timer", () => {
    expect(jest.getTimerCount()).toBe(0);
});

test.each(["scheduleNotificationsWorker", "sessionCleanerWorker", "invalidateGlobalNotificationCounter"])(
    "%s handles a dependency failure at the background boundary and can run again", async name => {
        const error = new Error("dependency unavailable");
        let failedCall;
        if (name === "scheduleNotificationsWorker") {
            failedCall = getContent;
            getContent.mockRejectedValueOnce(error);
        } else if (name === "sessionCleanerWorker") {
            failedCall = redis.scanIterator;
            redis.scanIterator.mockImplementationOnce(() => (async function* () { throw error; })());
        } else {
            failedCall = notificationService.getResetScheduledValue;
            failedCall.mockRejectedValueOnce(error);
        }
        const run = createBackgroundTask(name, workers[name]);
        await expect(run()).resolves.toBeUndefined();
        expect(console.error).toHaveBeenCalledWith(`Фоновая задача ${name} завершилась с ошибкой`, error);
        await expect(run()).resolves.toBeUndefined();
        expect(failedCall).toHaveBeenCalledTimes(2);
        expect(console.error).toHaveBeenCalledTimes(1);
    }
);
