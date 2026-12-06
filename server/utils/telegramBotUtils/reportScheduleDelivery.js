import { AppCoreConstants } from "../../constants/AppCoreConstantsClass.js";
import { escapeHtml, sendTelegramMessages } from "../telegramMessages.js";
import {
    deliveryDescription,
    isRateLimited,
    skippedDelivery,
} from "../telegramDelivery.js";

export async function reportScheduleDelivery(userId, recipients) {
    const failed = recipients.filter((report) => report.status !== "sent");

    if (!failed.length) {
        return null;
    }

    console.warn(
        "График доставлен не всем адресатам",
        JSON.stringify({ recipients }),
    );

    // Flood control may cover the entire bot. No further Telegram calls in this command.
    if (recipients.some(isRateLimited)) {
        return skippedDelivery(userId, "rate_limit");
    }

    const personal = recipients.find((report) => report.kind === "personal");

    if (
        personal?.parts.some((part) =>
            ["unauthorized", "recipient_unavailable"].includes(
                part.failure?.category,
            ),
        )
    ) {
        return skippedDelivery(userId, "recipient_unavailable");
    }

    const groups = recipients.filter((report) => report.kind === "group");
    const lines = ["Результат отправки графика"];

    if (personal) {
        lines.push(`Личный чат: ${deliveryDescription(personal)}.`);
    }

    if (recipients.some((report) => report.kind === "group_collection")) {
        lines.push("Список групп недоступен; отправка в группы не начата.");
    }

    if (groups.length) {
        lines.push(
            `Группы: полностью доставлено ${groups.filter((report) => report.status === "sent").length}/${groups.length}.`,
        );
        const failedGroups = groups.filter(
            (report) => report.status !== "sent",
        );

        for (const report of failedGroups.slice(0, 5)) {
            lines.push(
                `Группа «${report.label}»: ${deliveryDescription(report)}.`,
            );
        }

        if (failedGroups.length > 5) {
            lines.push(
                `Ещё групп с неполной доставкой: ${failedGroups.length - 5}.`,
            );
        }
    }

    const notice = await sendTelegramMessages(
        AppCoreConstants.TELEGRAM_BOT,
        userId,
        [escapeHtml(lines.join("\n"))],
    );

    if (notice.status !== "sent") {
        console.warn(
            "Результат доставки графика не подтверждён",
            JSON.stringify({ notice }),
        );
    }

    return notice;
}
