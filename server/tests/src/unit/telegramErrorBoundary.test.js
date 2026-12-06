import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

let bot;
let protect;
const message = { from: { id: 42 }, chat: { id: -100 }, text: "/status" };
const query = { id: "query-id", from: { id: 42 }, data: "action" };

jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { TELEGRAM_BOT: bot },
}));

beforeEach(async () => {
    jest.resetModules();
    jest.spyOn(console, "error").mockImplementation(() => {});
    bot = {
        sendMessage: jest.fn().mockResolvedValue({}),
        answerCallbackQuery: jest.fn().mockResolvedValue(true),
    };
    ({ withTelegramErrorBoundary: protect } =
        await import("../../../middleware/withTelegramErrorBoundary.js"));
});
afterEach(() => jest.restoreAllMocks());

test("a successful command receives all original arguments without extra messages", async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    const match = ["/status"];

    await protect(handler, "/status")(message, match);
    expect(handler).toHaveBeenCalledWith(message, match);
    expect(bot.sendMessage).not.toHaveBeenCalled();
    expect(bot.answerCallbackQuery).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
});

test.each(["sync", "async"])(
    "a %s command failure is handled and reported to the initiating user",
    async (kind) => {
        const error = new Error("database unavailable");
        const handler = jest.fn(() => {
            if (kind === "sync") {
                throw error;
            }

            return Promise.reject(error);
        });

        await expect(
            protect(handler, "/status")(message),
        ).resolves.toBeUndefined();
        expect(bot.sendMessage).toHaveBeenCalledWith(42, expect.any(String));
        expect(bot.sendMessage.mock.calls[0][1]).not.toContain(error.message);
        expect(bot.sendMessage).toHaveBeenCalledTimes(1);
        expect(console.error).toHaveBeenCalledWith(
            "Ошибка обработчика Telegram /status",
            error,
        );
        expect(handler).toHaveBeenCalledTimes(1);
    },
);

test("a later request can succeed after a failed request without automatic retries", async () => {
    const handler = jest
        .fn()
        .mockRejectedValueOnce(new Error("temporary"))
        .mockResolvedValue(undefined);
    const run = protect(handler, "/status");

    await run(message);
    expect(handler).toHaveBeenCalledTimes(1);
    await run(message);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(bot.sendMessage).toHaveBeenCalledTimes(1);
});

test("failure to send the error notice is logged once and does not escape", async () => {
    bot.sendMessage.mockRejectedValue(new Error("Telegram unavailable"));
    const handler = jest.fn().mockRejectedValue(new Error("request failed"));

    await expect(protect(handler, "/status")(message)).resolves.toBeUndefined();
    expect(bot.sendMessage).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledTimes(2);
    expect(bot.answerCallbackQuery).not.toHaveBeenCalled();
});

test("a callback failure answers that callback with an alert", async () => {
    const handler = jest.fn().mockRejectedValue(new Error("callback failed"));

    await expect(
        protect(handler, "callback_query", { isCallback: true })(query),
    ).resolves.toBeUndefined();
    expect(bot.answerCallbackQuery).toHaveBeenCalledWith("query-id", {
        text: expect.any(String),
        show_alert: true,
    });
    expect(bot.answerCallbackQuery).toHaveBeenCalledTimes(1);
    expect(bot.sendMessage).not.toHaveBeenCalled();
});

test("a failed callback error response is handled without a second response attempt", async () => {
    bot.answerCallbackQuery.mockRejectedValue(new Error("expired query"));
    const handler = jest.fn().mockRejectedValue(new Error("callback failed"));

    await expect(
        protect(handler, "callback_query", { isCallback: true })(query),
    ).resolves.toBeUndefined();
    expect(bot.answerCallbackQuery).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledTimes(2);
    expect(bot.sendMessage).not.toHaveBeenCalled();
});

test("successful callbacks keep responsibility for their own acknowledgements", async () => {
    await protect(jest.fn().mockResolvedValue(undefined), "callback_query", {
        isCallback: true,
    })(query);
    expect(bot.answerCallbackQuery).not.toHaveBeenCalled();
});

test("an event without a response address is logged without an invalid Telegram request", async () => {
    await protect(() => {
        throw new Error("invalid event");
    }, "/start")({});
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(bot.sendMessage).not.toHaveBeenCalled();
});

test("a command without a sender can report to its chat", async () => {
    await protect(() => {
        throw new Error("invalid sender");
    }, "/start")({ chat: { id: 100 } });
    expect(bot.sendMessage).toHaveBeenCalledWith(100, expect.any(String));
});

test("independent Telegram requests are not merged while one handler is waiting", async () => {
    let finish;
    const waiting = new Promise((resolve) => {
        finish = resolve;
    });
    const handler = jest
        .fn()
        .mockReturnValueOnce(waiting)
        .mockResolvedValue(undefined);
    const run = protect(handler, "/status");
    const first = run(message);

    await run({ from: { id: 43 } });
    expect(handler).toHaveBeenCalledTimes(2);
    finish();
    await first;
    expect(bot.sendMessage).not.toHaveBeenCalled();
});
