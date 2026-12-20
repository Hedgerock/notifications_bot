import {
    caseActiveQueuesFunction,
    caseAppStateFunction,
} from "./cases/index.js";
import { AppCoreConstants } from "../constants/AppCoreConstantsClass.js";
import {
    notificationFailureSummary,
    runNotificationJob,
} from "../utils/notificationRetry.js";

export function startNotificationWorker() {
    AppCoreConstants.NOTIFICATIONS.process(
        /**
         *
         * @param {import("bull").Job<NotificationFields>} job
         * @returns {Promise<unknown>}
         */
        async (job) => {
            //Антиспам
            await new Promise((res) =>
                setTimeout(res, Math.random() * 1500 + 500),
            );

            return runNotificationJob(job, (execution) => {
                const notificationsAbout = job.data?.notificationsAbout;

                switch (notificationsAbout) {
                    case "activeQueues":
                        return caseActiveQueuesFunction(job, execution);
                    case "appState":
                        return caseAppStateFunction(job);
                    default:
                        throw new Error(
                            `Уведомление для ${notificationsAbout} не найдено`,
                        );
                }
            });
        },
    );

    AppCoreConstants.NOTIFICATIONS.on("completed", (job, result) =>
        console.log("Job completed:", job.id, result),
    );
    AppCoreConstants.NOTIFICATIONS.on("failed", (job, err) =>
        console.error(
            "Job attempt failed:",
            job.id,
            notificationFailureSummary(job, err),
            err,
        ),
    );
    AppCoreConstants.NOTIFICATIONS.on("stalled", (job) =>
        console.warn("Job stalled:", job?.id ?? job),
    );
    AppCoreConstants.NOTIFICATIONS.on("error", (error) =>
        console.error("Notification queue error:", error),
    );
}
