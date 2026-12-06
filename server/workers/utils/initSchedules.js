import { userService } from "../../service/index.js";
import { startTodoNotification } from "./startTodoNotification.js";
import { NotificationConstants } from "../../constants/index.js";

/** @param {NotificationSchedule[]} schedules */
export async function initSchedules(schedules, assertCurrent = () => {}) {
    let offset = 0;

    while (true) {
        const users = await userService.getAllSubscribedUsers(
            offset,
            NotificationConstants.USER_BATCH_SIZE,
        );

        for (const user of users) {
            const userTimeBeforeNotify = user.time.time_value_minutes;
            const userQueues = await user.queues;

            if (!user.is_muted) {
                await startTodoNotification(
                    {
                        userId: user.social_media_id,
                        notificationFor: "user",
                        queues: userQueues,
                        timeBeforeNotify: userTimeBeforeNotify,
                    },
                    schedules,
                    assertCurrent,
                );
            }

            const groups = await user.groups;

            if (groups.length) {
                for (const group of groups) {
                    const groupTimeBeforeNotify = group.time.time_value_minutes;
                    const groupQueues = group.groupQueues;

                    if (!group.is_muted) {
                        await startTodoNotification(
                            {
                                userId: user.social_media_id,
                                groupId: group.group_id,
                                notificationFor: "group",
                                queues: groupQueues,
                                timeBeforeNotify: groupTimeBeforeNotify,
                            },
                            schedules,
                            assertCurrent,
                        );
                    }
                }
            }
        }

        if (users.length < NotificationConstants.USER_BATCH_SIZE) {
            break;
        }

        offset += NotificationConstants.USER_BATCH_SIZE;
    }
}
