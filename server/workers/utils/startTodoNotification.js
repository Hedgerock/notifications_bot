import {notificationService} from "../../service/index.js";
import {format} from "../../utils/format.js";

/**
 * @param {NotificationParams} options
 * @param {NotificationSchedule[]} schedules
 * @returns {Promise<void>}
 */
export async function startTodoNotification(options, schedules, assertCurrent = () => {}) {
    const {notificationFor, queues, userId, timeBeforeNotify, groupId} = options;
    for (const schedule of schedules) {
        assertCurrent();
        const {finalQueues, codes} = notificationService.getQueuesForWorkAndCodes(
            queues, schedule.events, timeBeforeNotify);
        if (!finalQueues.length) continue;

        const rawKey = notificationService.getRawNotificationKey(notificationFor);
        const redisKey = notificationFor === "group"
            ? format(rawKey, userId, groupId, codes) : format(rawKey, userId, codes);
        const notificationFields = {
            notificationsAbout: "activeQueues",
            currentFields: {
                user_id: userId,
                ...(notificationFor === "group" ? {group_id: groupId} : {}),
                time_before_notify: timeBeforeNotify,
                queues_data: finalQueues,
                queue_codes: codes,
                notification_for: notificationFor,
                redis_key: redisKey,
                schedule_date: schedule.scheduleDate
            }
        };
        const isSent = await notificationService.isNotificationSent(notificationFor, notificationFields);
        if (isSent) continue;
        assertCurrent();
        const current = notificationService.getQueuesForWorkAndCodes(queues, schedule.events, timeBeforeNotify);
        if (current.codes !== codes) continue;
        await notificationService.addNewJob(notificationFields, {delay: 0});
    }
}
