import { escapeHtml, sendTelegramMessages } from "../../../telegramMessages.js";
import {
    UTILITY_DELIMITER_FOR_DATA,
    UTILITY_TODAY_CONTENT,
    UTILITY_TOMORROW_CONTENT,
} from "../../../../dictionary/index.js";
import { groupService } from "../../../../service/group/GroupService.js";
import { getCurrentContentForSpecificQueues } from "../../commands/utils/index.js";
import { AppCoreConstants } from "../../../../constants/AppCoreConstantsClass.js";
import { caseCloseOptionFunction } from "./caseCloseOptionFunction.js";
import { botOnGroupOptionsFunction } from "../../commands/index.js";
import {
    classifyTelegramError,
    deliveryDescription,
    isRateLimited,
    skippedDelivery,
} from "../../../telegramDelivery.js";

/**
 *
 * @param {TelegramCallbackQuery} query
 * @param {string} data
 * @returns {Promise<object>}
 */
export async function caseSendGroupStatusFunction(query, data) {
    const [_, groupTitle, groupId, todayOrTomorrow] = data.split(
        UTILITY_DELIMITER_FOR_DATA,
    );
    const userId = query.from.id;
    let isTomorrowContent;

    switch (todayOrTomorrow) {
        case UTILITY_TOMORROW_CONTENT:
            isTomorrowContent = true;
            break;
        case UTILITY_TODAY_CONTENT:
            isTomorrowContent = false;
            break;
        default:
            throw new Error(`Значение: ${isTomorrowContent} не найдено`);
    }

    let message, report;

    try {
        const queues = await groupService.getGroupQueues(groupId);
        const { messages } = await getCurrentContentForSpecificQueues(queues, {
            isTomorrowContent: isTomorrowContent,
            messageType: "info",
            isResponseRequired: true,
        });

        report = await sendTelegramMessages(
            AppCoreConstants.TELEGRAM_BOT,
            groupId,
            messages,
        );
        message =
            report.status === "sent"
                ? `Информация о статусе на ${isTomorrowContent ? "завтра" : "сегодня"} отключений для группы ${groupTitle} была успешно отправлена`
                : `График для группы ${groupTitle}: ${deliveryDescription(report)}.`;
    } catch {
        message = "Не удалось завершить отправку графика в группу.";
        report = {
            recipientId: String(groupId),
            status: "preparation_failed",
            sentParts: 0,
            totalParts: 0,
            parts: [],
        };
    }

    if (report.status !== "sent") {
        console.warn(
            "Групповая доставка графика не завершена",
            JSON.stringify({ report }),
        );
    }

    if (isRateLimited(report)) {
        return {
            recipients: [report],
            notice: skippedDelivery(userId, "rate_limit"),
        };
    }

    const menu = {};

    try {
        await caseCloseOptionFunction(userId);
        menu.close = { status: "completed" };
    } catch (error) {
        menu.close = {
            status: "failed",
            failure: classifyTelegramError(error),
        };
        console.warn(
            "Не удалось закрыть групповое меню",
            JSON.stringify({ userId, operation: menu.close }),
        );

        if (menu.close.failure.category === "rate_limit") {
            menu.open = { status: "skipped", reason: "rate_limit" };

            return {
                recipients: [report],
                notice: skippedDelivery(userId, "rate_limit"),
                menu,
            };
        }
    }

    const notice = await sendTelegramMessages(
        AppCoreConstants.TELEGRAM_BOT,
        userId,
        [escapeHtml(message)],
    );

    if (notice.status !== "sent") {
        console.warn(
            "Результат групповой доставки не подтверждён",
            JSON.stringify({ notice }),
        );
        menu.open = {
            status: "skipped",
            reason: isRateLimited(notice)
                ? "rate_limit"
                : "notice_not_confirmed",
        };
    } else if (menu.close.status !== "completed") {
        menu.open = { status: "skipped", reason: "close_failed" };
    } else {
        try {
            await botOnGroupOptionsFunction(query);
            menu.open = { status: "completed" };
        } catch (error) {
            menu.open = {
                status: "failed",
                failure: classifyTelegramError(error),
            };
            console.warn(
                "Не удалось открыть групповое меню",
                JSON.stringify({ userId, operation: menu.open }),
            );
        }
    }

    return { recipients: [report], notice, menu };
}
