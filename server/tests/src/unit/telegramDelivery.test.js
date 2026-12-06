import { expect, jest, test } from "@jest/globals";

import { classifyTelegramError } from "../../../utils/telegramDelivery.js";
import { sendTelegramMessages } from "../../../utils/telegramMessages.js";

const rejection = (errorCode, description = "", parameters) =>
    Object.assign(new Error(`secret request URL: ${description}`), {
        code: "ETELEGRAM",
        response: {
            body: { ok: false, error_code: errorCode, description, parameters },
        },
    });

test.each([
    [400, "Bad Request: message is too long", "invalid_message"],
    [
        400,
        "Bad Request: can't parse entities: unexpected tag",
        "invalid_message",
    ],
    [400, "Bad Request: chat not found", "recipient_unavailable"],
    [400, "Bad Request: another reason", "invalid_request"],
    [401, "Unauthorized", "unauthorized"],
    [403, "Forbidden: bot was blocked", "recipient_unavailable"],
    [429, "Too Many Requests", "rate_limit"],
    [503, "Service Unavailable", "temporary"],
    [409, "Conflict", "telegram_rejection"],
])(
    "explicit rejection %i / %s is classified without leaking the raw error",
    (code, description, category) => {
        const result = classifyTelegramError(rejection(code, description));

        expect(result).toEqual({
            status: "rejected",
            category,
            errorCode: code,
            retryAfterSeconds: null,
        });
        expect(JSON.stringify(result)).not.toContain("secret");
    },
);

test.each([
    new Error("timeout"),
    { code: "EFATAL", cause: { code: "ECONNRESET" } },
    { code: "EPARSE", response: { statusCode: 502, body: "gateway error" } },
    { code: "ETELEGRAM", response: { statusCode: 400 } },
    { code: "ETELEGRAM", response: { body: { ok: true, error_code: 400 } } },
])(
    "a transport failure or an untrusted response remains unknown (%j)",
    (error) => {
        expect(classifyTelegramError(error)).toEqual({
            status: "unknown",
            category: "transport",
            errorCode: null,
            retryAfterSeconds: null,
        });
    },
);

test.each([30, 0, -1, "30", null, NaN, Infinity])(
    "retry_after is retained only as positive integer seconds (%s)",
    (value) => {
        expect(
            classifyTelegramError(
                rejection(429, "limit", { retry_after: value }),
            ).retryAfterSeconds,
        ).toBe(value === 30 ? 30 : null);
    },
);

test("a permanent rejection retains earlier receipts and marks the remaining parts unattempted", async () => {
    const bot = {
        sendMessage: jest
            .fn()
            .mockResolvedValueOnce({ message_id: 7 })
            .mockRejectedValueOnce(rejection(403)),
    };
    const result = await sendTelegramMessages(bot, 42, ["one", "two", "three"]);

    expect(result).toMatchObject({
        recipientId: "42",
        status: "partial",
        sentParts: 1,
        totalParts: 3,
    });
    expect(result.parts).toEqual([
        { part: 1, status: "sent", messageId: 7 },
        {
            part: 2,
            status: "rejected",
            failure: {
                status: "rejected",
                category: "recipient_unavailable",
                errorCode: 403,
                retryAfterSeconds: null,
            },
        },
        { part: 3, status: "skipped", reason: "previous_part_failed" },
    ]);
    expect(bot.sendMessage).toHaveBeenCalledTimes(2);
});

test("a successful multipart delivery retains all message ids in order", async () => {
    const bot = {
        sendMessage: jest
            .fn()
            .mockResolvedValueOnce({ message_id: 7 })
            .mockResolvedValueOnce({ message_id: 8 }),
    };

    expect(
        await sendTelegramMessages(bot, "-100", ["one", "two"]),
    ).toMatchObject({
        status: "sent",
        sentParts: 2,
        totalParts: 2,
        parts: [{ messageId: 7 }, { messageId: 8 }],
    });
});
