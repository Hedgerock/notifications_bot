import { getQueue, getScrapper } from "../service/index.js";
import { initSchedules } from "./utils/initSchedules.js";
import { getNotificationSchedules } from "./utils/getNotificationSchedules.js";

export async function scheduleNotificationsWorker() {
    const scrapper = getScrapper(),
        view = await scrapper.getScheduleView();
    const schedules = getNotificationSchedules(view, getQueue().getQueues());

    // Changes and cancellations can happen with no event in the reminder window.
    await initSchedules(schedules, () =>
        scrapper.assertScheduleViewCurrent(view),
    );
}
