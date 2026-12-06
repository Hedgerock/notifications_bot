import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

import { CASE_SEND_GROUP_STATUS_OPTION } from "../../../dictionary/index.js";

const sendGroup = jest.fn(),
    answer = jest.fn();

jest.unstable_mockModule("../../../service/index.js", () => ({
    getQueue: () => ({ getQueues: () => [] }),
}));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: { TELEGRAM_BOT: { answerCallbackQuery: answer } },
}));
jest.unstable_mockModule(
    "../../../utils/telegramBotUtils/callbacks/cases/index.js",
    () => ({
        ...Object.fromEntries(
            [
                "caseCloseOptionFunction",
                "caseCurrentGroupOptionsFunction",
                "caseMuteUnmuteSelectionFunction",
                "caseQueueSelectionFunction",
                "caseSpecificUpdateOptionFunction",
                "caseSubscribedStatusFunction",
                "caseSubscriptionDecisionFunction",
                "caseSuccessSelection",
                "caseTimeUpdateStatusFunction",
                "caseUpdateAllFunction",
            ].map((name) => [name, jest.fn()]),
        ),
        caseSendGroupStatusFunction: sendGroup,
    }),
);
jest.unstable_mockModule(
    "../../../utils/telegramBotUtils/callbacks/cases/caseBackPreviousPositionFunction.js",
    () => ({ caseBackPreviousPositionFunction: jest.fn() }),
);
jest.unstable_mockModule(
    "../../../utils/telegramBotUtils/callbacks/cases/caseSpecificSubscriptionOption.js",
    () => ({ caseSpecificSubscriptionOption: jest.fn() }),
);

let dispatch;
const query = {
    id: "callback-id",
    from: { id: 42 },
    data: `${CASE_SEND_GROUP_STATUS_OPTION}_title_-100_todayContent`,
};
const limited = {
    parts: [{ failure: { category: "rate_limit", retryAfterSeconds: 30 } }],
};

beforeEach(async () => {
    jest.resetModules();
    sendGroup.mockReset();
    answer.mockReset().mockResolvedValue(true);
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    ({ botCallBackQueryFunction: dispatch } =
        await import("../../../utils/telegramBotUtils/callbacks/botCallbackQueryFunction.js"));
});
afterEach(() => jest.restoreAllMocks());

test.each(["graph", "notice", "close", "open"])(
    "the dispatcher makes no acknowledgement after rate limiting the %s",
    async (stage) => {
        sendGroup.mockResolvedValue({
            recipients: stage === "graph" ? [limited] : [],
            notice: stage === "notice" ? limited : null,
            menu: ["close", "open"].includes(stage)
                ? {
                      [stage]: {
                          status: "failed",
                          failure: { category: "rate_limit" },
                      },
                  }
                : undefined,
        });
        await dispatch(query);
        expect(sendGroup).toHaveBeenCalledWith(query, query.data);
        expect(answer).not.toHaveBeenCalled();
    },
);

test("a successful group callback keeps its ordinary acknowledgement", async () => {
    sendGroup.mockResolvedValue({
        recipients: [{ status: "sent", parts: [] }],
        notice: { status: "sent", parts: [] },
    });
    await dispatch(query);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(answer).toHaveBeenCalledWith(query.id);
});

test.each(["close", "open"])(
    "a non-rate-limited %s failure still acknowledges the group callback",
    async (stage) => {
        sendGroup.mockResolvedValue({
            recipients: [{ status: "sent", parts: [] }],
            notice: { status: "sent", parts: [] },
            menu: {
                [stage]: {
                    status: "failed",
                    failure: { category: "transport" },
                },
            },
        });
        await dispatch(query);
        expect(answer).toHaveBeenCalledTimes(1);
    },
);

test.each([
    new Error("private request URL"),
    Object.assign(new Error("private request URL"), {
        code: "ETELEGRAM",
        response: {
            body: {
                ok: false,
                error_code: 429,
                parameters: { retry_after: 30 },
            },
        },
    }),
    Object.assign(new Error("private request URL"), {
        code: "ETELEGRAM",
        response: { body: { ok: false, error_code: 400 } },
    }),
])(
    "an acknowledgement failure does not report a delivered graph as failed (%j)",
    async (error) => {
        sendGroup.mockResolvedValue({
            recipients: [{ status: "sent", parts: [] }],
            notice: { status: "sent", parts: [] },
        });
        answer.mockRejectedValueOnce(error);
        const { withTelegramErrorBoundary } =
            await import("../../../middleware/withTelegramErrorBoundary.js");

        await withTelegramErrorBoundary(dispatch, "callback", {
            isCallback: true,
        })(query);
        expect(answer).toHaveBeenCalledTimes(1);
        expect(console.error).not.toHaveBeenCalled();
        expect(console.warn).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(console.warn.mock.calls)).not.toContain(
            "private request URL",
        );
    },
);
