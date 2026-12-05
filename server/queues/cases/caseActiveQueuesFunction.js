import {caseScheduleNotificationBatch} from "./caseScheduleNotificationBatch.js";
import {notificationService} from "../../service/index.js";
import {getTextContent} from "../utils/getTextContent.js";
import {createNotificationEvent, getNotificationQueueCodes} from "../../utils/notificationEvent.js";
import {AppCoreConstants} from "../../constants/AppCoreConstantsClass.js";

/** @param {import("bull").Job<NotificationFields>} job */
export async function caseActiveQueuesFunction(job) {
    const fields = job.data.currentFields;
    if(fields?.operations) return caseScheduleNotificationBatch(job);
    if (!Array.isArray(fields?.queues_data) || !fields.queues_data.length ||
        (fields.event_id && fields.queues_data.length !== 1)) throw new TypeError("Invalid notification job");
    const outcomes = [];
    for (const queue of fields.queues_data) {
        const event = createNotificationEvent(fields, queue);
        if (fields.event_id && (fields.event_id !== event.id || fields.redis_key !== event.stateKey)) {
            throw new TypeError("Notification identity mismatch");
        }
        const previous = await notificationService.getDeliveryState(event);
        if (previous) {
            outcomes.push({eventId: event.id, status: "suppressed", previousStatus: previous.status});
            continue;
        }
        const legacySent = await notificationService.isLegacyEventSent(event);
        const text = getTextContent({...fields, queues_data: [queue], queue_codes: getNotificationQueueCodes(queue)});
        if (!await notificationService.beginDelivery(event, legacySent)) {
            outcomes.push({eventId: event.id, status: "suppressed"});
            continue;
        }
        if (legacySent) {
            outcomes.push({eventId: event.id, status: "suppressed", previousStatus: "legacy-sent"});
            continue;
        }
        let message;
        try {
            message = await AppCoreConstants.TELEGRAM_BOT.sendMessage(event.recipientId, text, {parse_mode: "HTML"});
        } catch (error) {
            const body = error?.response?.body;
            const rejected = error?.code === "ETELEGRAM" && body?.ok === false && Number.isInteger(body.error_code);
            try {
                await notificationService.finishDelivery(event, rejected ? "rejected" : "unknown",
                    rejected ? {telegramErrorCode: body.error_code} : {});
            } catch (stateError) {
                console.error(`Не удалось записать результат события ${event.id}`, stateError);
            }
            throw error;
        }
        await notificationService.finishDelivery(event, "sent",
            Number.isSafeInteger(message?.message_id) ? {telegramMessageId: message.message_id} : {});
        outcomes.push({eventId: event.id, status: "sent"});
    }
    return outcomes;
}
