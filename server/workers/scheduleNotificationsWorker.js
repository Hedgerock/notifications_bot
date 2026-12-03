import {getQueue, getScrapper} from "../service/index.js";
import {NotificationConstants} from "../constants/index.js";
import {isInNotificationWindow} from "../utils/notificationTime.js";
import {initSchedules} from "./utils/initSchedules.js";
import {getNotificationSchedules} from "./utils/getNotificationSchedules.js";

export async function scheduleNotificationsWorker() {
    const scrapper = getScrapper();
    const view = await scrapper.getScheduleView();
    const schedules = getNotificationSchedules(view, getQueue().getQueues());
    const now = new Date();
    const hasUpcoming = schedules.some(schedule => Object.values(schedule.events).some(events =>
        events.some(event => isInNotificationWindow(event.startsAt, now,
            NotificationConstants.MAX_VALUE_OF_TIME_NOTIFICATION_IN_MINUTES))));

    if (!hasUpcoming) {
        console.log("Ближайшие отключения в окне уведомления отсутствуют");
        return;
    }
    await initSchedules(schedules, () => scrapper.assertScheduleViewCurrent(view));
}
