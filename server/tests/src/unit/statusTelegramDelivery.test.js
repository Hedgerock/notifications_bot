import {
    afterAll,
    afterEach,
    beforeEach,
    expect,
    jest,
    test,
} from "@jest/globals";

import { recordDevScenario } from "../../helpers/recordDevScenario.js";

const queues = Array.from({ length: 12 }, (_, i) => ({
    code: `${Math.floor(i / 2) + 1}.${(i % 2) + 1}`,
}));
const selectors = {
    STATUS_ENABLE: "on",
    STATUS_PROBABLY: "maybe",
    STATUS_OFF: "off",
    STATUS_SURE_OFF: "extra",
};
const originalEnv = Object.fromEntries(
    Object.keys(selectors).map((key) => [key, process.env[key]]),
);
let send,
    answer,
    content,
    getQueues,
    groupService,
    status,
    tomorrow,
    callback,
    delivery;
const validate = jest.fn(),
    update = jest.fn(),
    close = jest.fn(),
    groupsMenu = jest.fn();

jest.unstable_mockModule("../../../service/index.js", () => ({
    userService: { getUserQueues: getQueues },
    getQueue: () => ({ getInvolvedQueues: content }),
}));
jest.unstable_mockModule("../../../service/group/GroupService.js", () => ({
    groupService,
}));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {
        TELEGRAM_BOT: { sendMessage: send, answerCallbackQuery: answer },
    },
}));
jest.unstable_mockModule(
    "../../../utils/telegramBotUtils/botValidateCurrentSession.js",
    () => ({
        botValidateCurrentSession: validate,
    }),
);
jest.unstable_mockModule(
    "../../../utils/telegramBotUtils/commands/botOnUpdateFunction.js",
    () => ({
        botOnUpdateFunction: update,
    }),
);
jest.unstable_mockModule(
    "../../../utils/telegramBotUtils/commands/index.js",
    () => ({
        botOnGroupOptionsFunction: groupsMenu,
    }),
);
jest.unstable_mockModule(
    "../../../utils/telegramBotUtils/callbacks/cases/caseCloseOptionFunction.js",
    () => ({ caseCloseOptionFunction: close }),
);
const plain = (html) =>
    html
        .replace(/<[^>]*>/g, "")
        .replace(/&quot;/g, '"')
        .replace(/&gt;/g, ">")
        .replace(/&lt;/g, "<")
        .replace(/&amp;/g, "&");

beforeEach(async () => {
    jest.resetModules();
    jest.clearAllMocks();
    Object.assign(process.env, selectors);

    for (const mock of [validate, update, close, groupsMenu]) {
        mock.mockReset().mockResolvedValue(undefined);
    }

    delivery = undefined;
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    answer = jest.fn().mockResolvedValue(true);
    send = jest.fn(async (_id, text, options) => {
        if (typeof text !== "string" || plain(text).length > 4096) {
            throw Object.assign(new Error("400 message is too long"), {
                code: "ETELEGRAM",
            });
        }

        return { message_id: 1 };
    });
    getQueues = jest.fn().mockResolvedValue({ queues });
    groupService = {
        getGroupsByUserId: jest
            .fn()
            .mockResolvedValue([
                { group_id: "-100", is_subscriber: true, is_muted: false },
            ]),
        getGroupQueues: jest.fn().mockResolvedValue(queues),
    };
    const hh = (m) =>
        `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const actualSelectedRows = Array.from({ length: 48 }, (_, i) => ({
        time: `${hh(i * 30)}-${hh((i + 1) * 30)}`,
        values: queues.map((q) => ({
            content: q.code,
            className: ["maybe", "off", "extra"][i % 3],
        })),
    }));

    content = jest.fn().mockResolvedValue({
        actualSelectedRows,
        actualQueuesKeys: queues.map((q) => q.code),
        startIndex: Object.fromEntries(queues.map((q) => [q.code, [[0, 47]]])),
    });
    ({ botOnStatusFunction: status } =
        await import("../../../utils/telegramBotUtils/commands/botOnStatusFunction.js"));
    ({ botOnTomorrowStatusFunction: tomorrow } =
        await import("../../../utils/telegramBotUtils/commands/botOnTomorrowStatusFunction.js"));
    ({ caseSendGroupStatusFunction: callback } =
        await import("../../../utils/telegramBotUtils/callbacks/cases/caseSendGroupStatusFunction.js"));
});
afterEach(async () => {
    await recordDevScenario({
        name: expect.getState().currentTestName,
        send,
        delivery,
    });
    jest.restoreAllMocks();
});
afterAll(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
        if (value === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = value;
        }
    }
});

test("/status sends every selected queue across bounded HTML messages", async () => {
    await status({ from: { id: 42 } }, { withGroupNotification: false });
    expect(send.mock.calls.length).toBeGreaterThanOrEqual(4);

    for (const [id, text, options] of send.mock.calls) {
        expect(id).toBe(42);
        expect(options).toEqual({ parse_mode: "HTML" });
        expect(plain(text).length).toBeLessThanOrEqual(4096);
        expect((text.match(/<b>Очередь /g) || []).length).toBeLessThanOrEqual(
            3,
        );
    }

    const all = send.mock.calls.map(([, text]) => text).join("\n");

    for (const queue of queues) {
        expect(all).toContain(`Очередь ${queue.code}`);
    }

    expect(all).toContain("Дополнительное отключение");
});
test("a small personal selection and all group queues both receive bounded answers", async () => {
    getQueues.mockResolvedValue({ queues: queues.slice(0, 2) });
    await status({ from: { id: 42 } });
    expect(send.mock.calls.some(([id]) => id === 42)).toBe(true);
    expect(send.mock.calls.some(([id]) => id === "-100")).toBe(true);
    const groupText = send.mock.calls
        .filter(([id]) => id === "-100")
        .map(([, text]) => text)
        .join("\n");

    for (const queue of queues) {
        expect(groupText).toContain(`Очередь ${queue.code}`);
    }
});
test("/tomorrow uses HTML mode for every personal and group part", async () => {
    await tomorrow({ from: { id: 42 } });
    expect(content.mock.calls.every(([tomorrow]) => tomorrow === true)).toBe(
        true,
    );
    expect(
        send.mock.calls.every(
            ([, text, options]) =>
                text.startsWith("<b>Завтра · ") &&
                options?.parse_mode === "HTML",
        ),
    ).toBe(true);
});
test("a group with no selected queues receives an explicit selection message", async () => {
    groupService.getGroupQueues.mockResolvedValue([]);
    await status({ from: { id: 42 } });
    expect(send.mock.calls.filter(([id]) => id === "-100")).toEqual([
        [
            "-100",
            "Очереди не выбраны. Выберите очереди для получения графика.",
            { parse_mode: "HTML" },
        ],
    ]);
});
test("the group callback sends all parts before confirming success", async () => {
    await callback({ from: { id: 42 } }, "group_title_-100_todayContent");
    expect(send.mock.calls.some(([id]) => id === "-100")).toBe(true);
    expect(send.mock.calls.at(-1)[0]).toBe(42);
    expect(send.mock.calls.at(-1)[1]).toContain("успешно отправлена");
});

const reject = (code, description = "", parameters) =>
    Object.assign(new Error(`private error: ${description}`), {
        code: "ETELEGRAM",
        response: {
            body: { ok: false, error_code: code, description, parameters },
        },
    });

function twoGroups() {
    getQueues.mockResolvedValue({ queues: queues.slice(0, 1) });
    groupService.getGroupsByUserId.mockResolvedValue([
        {
            group_id: "-100",
            group_name: "Первая",
            is_subscriber: true,
            is_muted: false,
        },
        {
            group_id: "-200",
            group_name: "Вторая",
            is_subscriber: true,
            is_muted: false,
        },
    ]);
}

test("a partial group delivery is reported without preventing another group", async () => {
    twoGroups();
    let firstGroupParts = 0;

    send.mockImplementation(async (id) => {
        if (id === "-100" && ++firstGroupParts === 2) {
            throw reject(400, "Bad Request: can't parse entities");
        }

        return { message_id: 7 };
    });
    delivery = await status({ from: { id: 42 } });
    expect(delivery.recipients.map((r) => r.status)).toEqual([
        "sent",
        "partial",
        "sent",
    ]);
    expect(delivery.recipients[1].sentParts).toBe(1);
    expect(delivery.recipients[1].parts.at(-1).status).toBe("skipped");
    expect(send.mock.calls.at(-1)[1]).toContain(
        "Группы: полностью доставлено 1/2",
    );
    expect(send.mock.calls.at(-1)[1]).toContain("ошибка формата сообщения");
    expect(send.mock.calls.at(-1)[1]).not.toContain("private error");
    expect(delivery.notice.status).toBe("sent");
});

test("an unavailable group does not hide delivery to the personal chat and the next group", async () => {
    twoGroups();
    send.mockImplementation(async (id) => {
        if (id === "-100") {
            throw reject(403);
        }

        return { message_id: 7 };
    });
    delivery = await status({ from: { id: 42 } });
    expect(delivery.recipients.map((r) => r.status)).toEqual([
        "sent",
        "rejected",
        "sent",
    ]);
    expect(send.mock.calls.filter(([id]) => id === "-100")).toHaveLength(1);
    expect(send.mock.calls.at(-1)[1]).toContain("чат недоступен");
});

test("an unknown group outcome is reported without retrying its graph", async () => {
    twoGroups();
    send.mockImplementation(async (id) => {
        if (id === "-100") {
            throw new Error("lost response");
        }

        return { message_id: 7 };
    });
    delivery = await status({ from: { id: 42 } });
    expect(delivery.recipients.map((r) => r.status)).toEqual([
        "sent",
        "unknown",
        "sent",
    ]);
    expect(send.mock.calls.filter(([id]) => id === "-100")).toHaveLength(1);
    expect(send.mock.calls.at(-1)[1]).toContain(
        "доставка части сообщений неизвестна",
    );
});

test("a personal timeout does not cancel independent group delivery or resend the personal graph", async () => {
    getQueues.mockResolvedValue({ queues: queues.slice(0, 1) });
    send.mockRejectedValueOnce(new Error("lost response"));
    delivery = await status({ from: { id: 42 } });
    expect(delivery.recipients.map((r) => r.status)).toEqual([
        "unknown",
        "sent",
    ]);
    expect(
        send.mock.calls.filter(
            ([id, text]) => id === 42 && text.startsWith("<b>Сегодня"),
        ),
    ).toHaveLength(1);
    expect(delivery.notice.status).toBe("sent");
});

test("flood control stops later groups and retains retry_after without an immediate notice", async () => {
    twoGroups();
    send.mockImplementation(async (id) => {
        if (id === "-100") {
            throw reject(429, "Too Many Requests", { retry_after: 30 });
        }

        return { message_id: 7 };
    });
    delivery = await status({ from: { id: 42 } });
    expect(delivery.recipients.map((r) => r.status)).toEqual([
        "sent",
        "rejected",
        "skipped",
    ]);
    expect(delivery.recipients[1].parts[0].failure.retryAfterSeconds).toBe(30);
    expect(delivery.recipients[2].reason).toBe("rate_limit");
    expect(delivery.notice).toMatchObject({
        status: "skipped",
        reason: "rate_limit",
    });
    expect(send.mock.calls.map(([id]) => id)).toEqual([42, "-100"]);
});

test("personal flood control prevents all group calls in this request", async () => {
    twoGroups();
    send.mockRejectedValueOnce(
        reject(429, "Too Many Requests", { retry_after: 1 }),
    );
    delivery = await status({ from: { id: 42 } });
    expect(delivery.recipients.map((r) => r.status)).toEqual([
        "rejected",
        "skipped",
        "skipped",
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(groupService.getGroupQueues).not.toHaveBeenCalled();
});

test("failure to prepare one group leaves the next group deliverable", async () => {
    twoGroups();
    groupService.getGroupQueues.mockRejectedValueOnce(
        new Error("database failure"),
    );
    delivery = await status({ from: { id: 42 } });
    expect(delivery.recipients.map((r) => r.status)).toEqual([
        "sent",
        "preparation_failed",
        "sent",
    ]);
    expect(send.mock.calls.at(-1)[1]).toContain("график не подготовлен");
});

test("failure to discover groups preserves the personal receipt and reports an unstarted fanout", async () => {
    getQueues.mockResolvedValue({ queues: queues.slice(0, 1) });
    groupService.getGroupsByUserId.mockRejectedValueOnce(
        new Error("database failure"),
    );
    delivery = await status({ from: { id: 42 } });
    expect(delivery.recipients[0].status).toBe("sent");
    expect(delivery.recipients[1]).toMatchObject({
        kind: "group_collection",
        status: "preparation_failed",
    });
    expect(send.mock.calls.at(-1)[1]).toContain("отправка в группы не начата");
});

test("failure of the delivery notice is recorded without another error response", async () => {
    getQueues.mockResolvedValue({ queues: queues.slice(0, 1) });
    send.mockImplementation(async (id, text) => {
        if (id === "-100") {
            throw reject(403);
        }

        if (text.startsWith("Результат")) {
            throw new Error("notice lost");
        }

        return { message_id: 7 };
    });
    delivery = await status({ from: { id: 42 } });
    expect(delivery.notice.status).toBe("unknown");
    expect(
        send.mock.calls.filter(([, text]) => text.startsWith("Результат")),
    ).toHaveLength(1);
});

test("tomorrow partial delivery uses the same recipient report contract", async () => {
    twoGroups();
    send.mockImplementation(async (id) => {
        if (id === "-100") {
            throw reject(403);
        }

        return { message_id: 7 };
    });
    delivery = await tomorrow({ from: { id: 42 } });
    expect(delivery.recipients.map((r) => r.status)).toEqual([
        "sent",
        "rejected",
        "sent",
    ]);
    expect(delivery.notice.status).toBe("sent");
    expect(content.mock.calls.every(([tomorrow]) => tomorrow === true)).toBe(
        true,
    );
});

test("tomorrow source errors propagate without exposing the exception text in Telegram", async () => {
    content.mockRejectedValueOnce(new Error("private database URL"));
    await expect(tomorrow({ from: { id: 42 } })).rejects.toThrow(
        "private database URL",
    );
    expect(send).not.toHaveBeenCalled();
});

test("the callback reports partial delivery instead of confirming success", async () => {
    send.mockResolvedValueOnce({ message_id: 7 }).mockRejectedValueOnce(
        reject(403),
    );
    delivery = await callback(
        { from: { id: 42 } },
        "group_title_-100_todayContent",
    );
    expect(delivery.recipients[0].status).toBe("partial");
    expect(send.mock.calls.at(-1)[1]).toContain("подтверждено 1/");
    expect(send.mock.calls.at(-1)[1]).not.toContain("успешно отправлена");
});

test("the callback makes no further Telegram calls after rate limiting", async () => {
    send.mockRejectedValueOnce(
        reject(429, "Too Many Requests", { retry_after: 15 }),
    );
    delivery = await callback(
        { from: { id: 42 } },
        "group_title_-100_todayContent",
    );
    expect(delivery.notice).toMatchObject({
        status: "skipped",
        reason: "rate_limit",
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    expect(groupsMenu).not.toHaveBeenCalled();
});

test("the callback records failure to load group queues before any group send", async () => {
    groupService.getGroupQueues.mockRejectedValueOnce(
        new Error("private database URL"),
    );
    delivery = await callback(
        { from: { id: 42 } },
        "group_title_-100_todayContent",
    );
    expect(delivery.recipients[0]).toMatchObject({
        recipientId: "-100",
        status: "preparation_failed",
        parts: [],
    });
    expect(send.mock.calls.map(([id]) => id)).toEqual([42]);
    expect(delivery.notice.status).toBe("sent");
    expect(send.mock.calls[0][1]).not.toContain("private database URL");
});

test.each(["sent", "partial", "unknown", "preparation_failed"])(
    "a menu close failure preserves a %s schedule result",
    async (outcome) => {
        if (outcome === "partial") {
            send.mockResolvedValueOnce({ message_id: 7 }).mockRejectedValueOnce(
                reject(403),
            );
        }

        if (outcome === "unknown") {
            send.mockRejectedValueOnce(new Error("graph response lost"));
        }

        if (outcome === "preparation_failed") {
            groupService.getGroupQueues.mockRejectedValueOnce(
                new Error("source failed"),
            );
        }

        close.mockRejectedValueOnce(new Error("private menu error"));
        delivery = await callback(
            { from: { id: 42 } },
            "group_title_-100_todayContent",
        );
        expect(delivery.recipients[0].status).toBe(outcome);
        const attempts =
            outcome === "sent"
                ? delivery.recipients[0].totalParts
                : outcome === "partial"
                  ? 2
                  : outcome === "unknown"
                    ? 1
                    : 0;

        expect(send.mock.calls.filter(([id]) => id === "-100")).toHaveLength(
            attempts,
        );
        expect(close).toHaveBeenCalledTimes(1);
        expect(delivery.menu).toMatchObject({
            close: { status: "failed" },
            open: { status: "skipped", reason: "close_failed" },
        });
        expect(delivery.notice.status).toBe("sent");
        expect(send.mock.calls.filter(([id]) => id === 42)).toHaveLength(1);
        expect(send.mock.calls.at(-1)[1]).not.toContain("private menu error");

        if (outcome === "sent") {
            expect(send.mock.calls.at(-1)[1]).toContain("успешно отправлена");
        } else {
            expect(send.mock.calls.at(-1)[1]).not.toContain(
                "успешно отправлена",
            );
        }

        expect(groupsMenu).not.toHaveBeenCalled();
    },
);

test("a menu reopen failure preserves both confirmed delivery receipts", async () => {
    groupsMenu.mockRejectedValueOnce(new Error("private menu error"));
    delivery = await callback(
        { from: { id: 42 } },
        "group_title_-100_todayContent",
    );
    expect(delivery.recipients[0].status).toBe("sent");
    expect(delivery.notice.status).toBe("sent");
    expect(delivery.menu).toMatchObject({
        close: { status: "completed" },
        open: { status: "failed" },
    });
    expect(send.mock.calls.filter(([id]) => id === "-100")).toHaveLength(
        delivery.recipients[0].totalParts,
    );
    expect(groupsMenu).toHaveBeenCalledTimes(1);
    expect(send.mock.calls.filter(([id]) => id === 42)).toHaveLength(1);
});

test.each(["close", "open"])(
    "a rate limit during menu %s preserves delivery and stops later calls",
    async (stage) => {
        (stage === "close" ? close : groupsMenu).mockRejectedValueOnce(
            reject(429, "Too Many Requests", { retry_after: 30 }),
        );
        const { withTelegramErrorBoundary } =
            await import("../../../middleware/withTelegramErrorBoundary.js");

        await withTelegramErrorBoundary(
            async (...args) => {
                delivery = await callback(...args);
            },
            "callback",
            { isCallback: true },
        )(
            { id: "query-id", from: { id: 42 } },
            "group_title_-100_todayContent",
        );
        expect(delivery.recipients[0].status).toBe("sent");
        expect(delivery.menu[stage]).toMatchObject({
            status: "failed",
            failure: { category: "rate_limit", retryAfterSeconds: 30 },
        });
        expect(answer).not.toHaveBeenCalled();
        expect(console.error).not.toHaveBeenCalled();

        if (stage === "close") {
            expect(delivery.notice).toMatchObject({
                status: "skipped",
                reason: "rate_limit",
            });
            expect(delivery.menu.open).toMatchObject({
                status: "skipped",
                reason: "rate_limit",
            });
            expect(send.mock.calls.every(([id]) => id === "-100")).toBe(true);
            expect(groupsMenu).not.toHaveBeenCalled();
        } else {
            expect(delivery.notice.status).toBe("sent");
            expect(groupsMenu).toHaveBeenCalledTimes(1);
        }
    },
);

test("an unknown callback notice is not repeated and prevents reopening the menu", async () => {
    send.mockImplementation(async (id) => {
        if (id === 42) {
            throw new Error("notice lost");
        }

        return { message_id: 7 };
    });
    delivery = await callback(
        { from: { id: 42 } },
        "group_title_-100_todayContent",
    );
    expect(delivery.recipients[0].status).toBe("sent");
    expect(delivery.notice.status).toBe("unknown");
    expect(delivery.menu.open).toEqual({
        status: "skipped",
        reason: "notice_not_confirmed",
    });
    expect(send.mock.calls.filter(([id]) => id === 42)).toHaveLength(1);
    expect(groupsMenu).not.toHaveBeenCalled();
});

test("a rate-limited callback notice prevents reopening the menu", async () => {
    send.mockImplementation(async (id) => {
        if (id === 42) {
            throw reject(429, "Too Many Requests", { retry_after: 15 });
        }

        return { message_id: 7 };
    });
    delivery = await callback(
        { from: { id: 42 } },
        "group_title_-100_todayContent",
    );
    expect(delivery.recipients[0].status).toBe("sent");
    expect(delivery.notice.status).toBe("rejected");
    expect(delivery.menu.open).toEqual({
        status: "skipped",
        reason: "rate_limit",
    });
    expect(send.mock.calls.filter(([id]) => id === 42)).toHaveLength(1);
    expect(groupsMenu).not.toHaveBeenCalled();
});
