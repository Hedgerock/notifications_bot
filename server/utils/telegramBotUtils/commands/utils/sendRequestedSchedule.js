import { userService } from "../../../../service/index.js";
import { AppCoreConstants } from "../../../../constants/AppCoreConstantsClass.js";
import { sendTelegramMessages } from "../../../telegramMessages.js";
import { isRateLimited } from "../../../telegramDelivery.js";
import { botValidateCurrentSession } from "../../botValidateCurrentSession.js";
import { botSendMessageToGroups } from "../../botSendMessageToGroups.js";
import { reportScheduleDelivery } from "../../reportScheduleDelivery.js";
import { botOnUpdateFunction } from "../botOnUpdateFunction.js";
import { getCurrentContentForSpecificQueues } from "./getCurrentContentForSpecificQueues.js";

export async function sendRequestedSchedule(
    msg,
    { isTomorrowContent = false, withGroupNotification = true } = {},
) {
    const userId = msg.from.id;

    await botValidateCurrentSession(userId);
    const { queues } = await userService.getUserQueues(userId);

    if (!queues?.length) {
        await botOnUpdateFunction(msg);

        return;
    }

    const { messages } = await getCurrentContentForSpecificQueues(queues, {
        isTomorrowContent,
        isResponseRequired: true,
        messageType: "info",
    });
    const personal = await sendTelegramMessages(
        AppCoreConstants.TELEGRAM_BOT,
        userId,
        messages,
    );
    let groups = [];

    if (withGroupNotification) {
        try {
            groups = await botSendMessageToGroups(userId, {
                isTomorrowContent,
                messageType: "info",
                blockedBy: isRateLimited(personal) ? "rate_limit" : null,
            });
        } catch {
            groups = [
                {
                    recipientId: null,
                    kind: "group_collection",
                    status: "preparation_failed",
                    sentParts: 0,
                    totalParts: 0,
                    parts: [],
                },
            ];
        }
    }

    const recipients = [
        { ...personal, kind: "personal" },
        ...groups.map((report) => ({
            ...report,
            kind: report.kind ?? "group",
        })),
    ];
    const notice = await reportScheduleDelivery(userId, recipients);

    return { recipients, notice };
}
