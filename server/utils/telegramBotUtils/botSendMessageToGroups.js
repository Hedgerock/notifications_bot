import { sendTelegramMessages } from "../telegramMessages.js";
import { groupService } from "../../service/group/GroupService.js";
import { getCurrentContentForSpecificQueues } from "./commands/utils/index.js";
import { AppCoreConstants } from "../../constants/AppCoreConstantsClass.js";
import { isRateLimited, skippedDelivery } from "../telegramDelivery.js";

/**
 *
 * @param {string} userId
 * @param {{isTomorrowContent: boolean, messageType: MessageType}} options
 * @returns {Promise<Array<object>>}
 */
export async function botSendMessageToGroups(
    userId,
    options = {
        isTomorrowContent: false,
        messageType: "info",
    },
) {
    const { isTomorrowContent, messageType, blockedBy } = options;
    const groups = (await groupService.getGroupsByUserId(userId))
        .filter((g) => g.is_subscriber)
        .filter((g) => !g.is_muted);

    const reports = [];
    let limited = blockedBy === "rate_limit";

    for (const group of groups) {
        const groupId = group.group_id;
        const label = String(group.group_name ?? groupId)
            .replace(/\s+/g, " ")
            .slice(0, 60);

        if (limited) {
            reports.push({ ...skippedDelivery(groupId, "rate_limit"), label });
            continue;
        }

        let messages;

        try {
            const queues = await groupService.getGroupQueues(groupId);

            ({ messages } = await getCurrentContentForSpecificQueues(queues, {
                isTomorrowContent,
                messageType,
                isResponseRequired: true,
            }));
        } catch {
            reports.push({
                recipientId: String(groupId),
                label,
                status: "preparation_failed",
                sentParts: 0,
                totalParts: 0,
                parts: [],
            });
            continue;
        }

        const report = await sendTelegramMessages(
            AppCoreConstants.TELEGRAM_BOT,
            groupId,
            messages,
        );

        reports.push({ ...report, label });
        limited = isRateLimited(report);
    }

    return reports;
}
