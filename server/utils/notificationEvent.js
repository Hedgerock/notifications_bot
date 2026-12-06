import { createHash } from "node:crypto";

import { parseScheduleInterval } from "./scheduleTime.js";
import { getNotificationStart } from "./notificationTime.js";
import {
    UTILITY_DELIMITER_FOR_DATA,
    UTILITY_EMPTY_VALUE,
} from "../dictionary/index.js";

export function normalizeTelegramId(value) {
    if (typeof value === "number" && !Number.isSafeInteger(value)) {
        throw new TypeError("Unsafe Telegram ID");
    }

    const id = String(value).trim();

    if (!/^-?\d+$/.test(id)) {
        throw new TypeError("Invalid Telegram ID");
    }

    return BigInt(id).toString();
}

export function getNotificationQueueCodes(queue) {
    return `${queue.code}${UTILITY_DELIMITER_FOR_DATA}${queue.content.time.split(UTILITY_EMPTY_VALUE).join(UTILITY_DELIMITER_FOR_DATA)}`;
}

/** Identity excludes collection revision, status details, creator ID of a group link, and lead time. */
export function createNotificationEvent(fields, queue) {
    const type = fields.notification_for;

    if (type !== "user" && type !== "group") {
        throw new TypeError("Invalid notification target");
    }

    const recipientId = normalizeTelegramId(
        type === "group" ? fields.group_id : fields.user_id,
    );

    if (typeof queue?.code !== "string" || !/^\d+\.\d+$/.test(queue.code)) {
        throw new TypeError("Invalid queue code");
    }

    const { start, end } = parseScheduleInterval(queue.content?.time);
    const startsAt = getNotificationStart(
        fields.schedule_date,
        queue.content.time,
    );

    if (startsAt === null) {
        throw new TypeError("Notification event has no valid start");
    }

    const canonical = [
        1,
        "outage-reminder",
        type,
        recipientId,
        fields.schedule_date,
        queue.code,
        start,
        end,
    ];
    const digest = createHash("sha256")
        .update(JSON.stringify(canonical))
        .digest("hex");

    return {
        id: `outage-v1-${digest}`,
        stateKey: `notification:delivery:v1:${digest}`,
        recipientId,
        recipientType: type,
        scheduleDate: fields.schedule_date,
        queueCode: queue.code,
        start,
        end,
        startsAt,
    };
}
