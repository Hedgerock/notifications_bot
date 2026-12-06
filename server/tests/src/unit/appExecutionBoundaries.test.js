import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

const express = jest.fn();

express.static = jest.fn();
express.json = jest.fn();
const checkUpdates = jest.fn();
const sessionCleanerWorker = jest.fn();
const scheduleNotificationsWorker = jest.fn();
const botCallBackQueryFunction = jest.fn();
const botDeleteMessage = jest.fn();
const userService = { getUserById: jest.fn() };
const commands = Object.fromEntries(
    [
        "botOnStartFunction",
        "botOnStatusFunction",
        "botOnTomorrowStatusFunction",
        "botOnUpdateFunction",
        "botOnSubscriptionFunction",
        "botOnGroupInitFunction",
        "botOnGroupDeleteFunction",
        "botOnGroupOptionsFunction",
    ].map((name) => [name, jest.fn()]),
);
let server;
let bot;
const originalNodeEnv = process.env.NODE_ENV;

jest.unstable_mockModule("express", () => ({ default: express }));
jest.unstable_mockModule("../../../utils/index.js", () => ({ checkUpdates }));
jest.unstable_mockModule("../../../workers/index.js", () => ({
    sessionCleanerWorker,
    scheduleNotificationsWorker,
}));
jest.unstable_mockModule("../../../queues/notifications.js", () => ({
    startNotificationWorker: jest.fn(),
}));
jest.unstable_mockModule("../../../routes/appRoutes.js", () => ({
    appRouter: {},
}));
jest.unstable_mockModule("../../../service/index.js", () => ({
    userService,
    getQueue: jest.fn(),
    getScrapper: jest.fn(),
    getHtmlService: jest.fn(),
}));
jest.unstable_mockModule(
    "../../../utils/telegramBotUtils/commands/index.js",
    () => commands,
);
jest.unstable_mockModule(
    "../../../utils/telegramBotUtils/callbacks/index.js",
    () => ({
        botCallBackQueryFunction,
    }),
);
jest.unstable_mockModule("../../../utils/telegramBotUtils/index.js", () => ({
    botDeleteMessage,
}));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {
        TELEGRAM_BOT: bot,
        ROOT_DIR: "/test-server",
        SERVER_PORT_VALUE: 3000,
    },
}));

beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers();
    process.env.NODE_ENV = "test";
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "log").mockImplementation(() => {});

    for (const handler of [
        checkUpdates,
        sessionCleanerWorker,
        scheduleNotificationsWorker,
        botCallBackQueryFunction,
        botDeleteMessage,
        ...Object.values(commands),
    ]) {
        handler.mockReset().mockResolvedValue(undefined);
    }

    userService.getUserById
        .mockReset()
        .mockResolvedValue({ social_media_id: "42" });
    bot = {
        onText: jest.fn(),
        on: jest.fn(),
        sendMessage: jest.fn().mockResolvedValue({}),
        sendChatAction: jest.fn().mockResolvedValue(true),
        answerCallbackQuery: jest.fn().mockResolvedValue(true),
    };
    server = { use: jest.fn(), listen: jest.fn() };
    express.mockReset().mockReturnValue(server);
    express.static.mockReset();
    express.json.mockReset();
    await import("../../../app.js");
    await server.listen.mock.calls[0][1]();
});
afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();

    if (originalNodeEnv === undefined) {
        delete process.env.NODE_ENV;
    } else {
        process.env.NODE_ENV = originalNodeEnv;
    }
});

test("startup registers exactly three periodic tasks and all existing Telegram commands", () => {
    expect(jest.getTimerCount()).toBe(3);
    expect(bot.onText).toHaveBeenCalledTimes(8);
    expect(bot.on).toHaveBeenCalledWith("callback_query", expect.any(Function));
    expect(checkUpdates).not.toHaveBeenCalled();
});

test.each([
    ["checkUpdates", 30_000, checkUpdates],
    ["sessionCleanerWorker", 25_000, sessionCleanerWorker],
    ["scheduleNotificationsWorker", 60_000, scheduleNotificationsWorker],
])(
    "the registered %s timer handles failure and runs again on the next tick",
    async (name, period, handler) => {
        const error = new Error("temporary dependency failure");

        handler.mockRejectedValueOnce(error);
        await jest.advanceTimersByTimeAsync(period);
        expect(handler).toHaveBeenCalledTimes(1);
        expect(console.error).toHaveBeenCalledWith(
            `Фоновая задача ${name} завершилась с ошибкой`,
            error,
        );
        await jest.advanceTimersByTimeAsync(period);
        expect(handler).toHaveBeenCalledTimes(2);
        expect(console.error).toHaveBeenCalledTimes(1);
    },
);

test("a slow scheduled pass does not overlap and does not stop other timers", async () => {
    let finish;

    scheduleNotificationsWorker.mockReturnValueOnce(
        new Promise((resolve) => {
            finish = resolve;
        }),
    );
    await jest.advanceTimersByTimeAsync(120_000);
    expect(scheduleNotificationsWorker).toHaveBeenCalledTimes(1);
    expect(sessionCleanerWorker).toHaveBeenCalledTimes(4);
    expect(checkUpdates).toHaveBeenCalledTimes(4);
    finish();
    await jest.advanceTimersByTimeAsync(0);
    expect(scheduleNotificationsWorker).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(scheduleNotificationsWorker).toHaveBeenCalledTimes(2);
});

test("every registered command handles a rejected business handler", async () => {
    for (const handler of Object.values(commands)) {
        handler.mockRejectedValue(new Error("command failed"));
    }

    const message = { from: { id: 42 }, chat: { id: -100 } };

    for (const [, callback] of bot.onText.mock.calls) {
        await expect(callback(message, [])).resolves.toBeUndefined();
    }

    for (const handler of Object.values(commands)) {
        expect(handler).toHaveBeenCalledTimes(1);
    }

    expect(bot.sendMessage).toHaveBeenCalledTimes(8);
    expect(bot.sendMessage.mock.calls.every(([chatId]) => chatId === 42)).toBe(
        true,
    );
});

test("the command boundary includes user validation and accepts a later successful request", async () => {
    const error = new Error("PostgreSQL unavailable");

    userService.getUserById.mockRejectedValueOnce(error);
    const callback = bot.onText.mock.calls.find(([regex]) =>
        regex.test("/status"),
    )[1];
    const message = { from: { id: 42 }, chat: { id: 42 } };

    await expect(callback(message)).resolves.toBeUndefined();
    expect(commands.botOnStatusFunction).not.toHaveBeenCalled();
    expect(bot.sendMessage).toHaveBeenCalledTimes(1);
    await expect(callback(message)).resolves.toBeUndefined();
    expect(commands.botOnStatusFunction).toHaveBeenCalledTimes(1);
    expect(bot.sendMessage).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(
        "Ошибка обработчика Telegram /status",
        error,
    );
});

test("the registered callback handler reports failure through answerCallbackQuery", async () => {
    botCallBackQueryFunction.mockRejectedValueOnce(
        new Error("callback failed"),
    );
    const callback = bot.on.mock.calls.find(
        ([name]) => name === "callback_query",
    )[1];
    const query = { id: "callback-id", from: { id: 42 }, data: "action" };

    await expect(callback(query)).resolves.toBeUndefined();
    expect(bot.answerCallbackQuery).toHaveBeenCalledWith("callback-id", {
        text: expect.any(String),
        show_alert: true,
    });
    expect(bot.sendMessage).not.toHaveBeenCalled();
    await expect(callback(query)).resolves.toBeUndefined();
    expect(botCallBackQueryFunction).toHaveBeenCalledTimes(2);
    expect(bot.answerCallbackQuery).toHaveBeenCalledTimes(1);
});
