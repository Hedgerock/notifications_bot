import { findIndexesOfCurrentQueues } from "../../utils/findIndexesOfCurrentQueues.js";
import { generateQueueContent } from "../../utils/generateQueueContent.js";
import { readQueueGraph } from "../../utils/scheduleComparison.js";
import { getNotificationStart } from "../../utils/notificationTime.js";

/** @returns {NotificationSchedule[]} */
export function getNotificationSchedules(view, queues) {
    const codes = queues.map((queue) => queue.code);
    const starts = new Map();
    const schedules = [];

    for (const [scheduleDate, rows] of [
        [view.dateKey, view.snapshot.rows],
        [view.tomorrowDate, view.snapshot.tomorrowRows],
    ]) {
        if (rows === null) {
            continue;
        }

        const events = {};

        for (const code of codes) {
            const groups = findIndexesOfCurrentQueues(rows, codes, code);

            events[code] = generateQueueContent(groups, code, rows).flatMap(
                (content) => {
                    const key = `${scheduleDate}:${content.time}`;

                    if (!starts.has(key)) {
                        const startsAt = getNotificationStart(
                            scheduleDate,
                            content.time,
                        );

                        starts.set(key, startsAt);

                        if (startsAt === null) {
                            console.warn(
                                `Не найдено начало интервала Europe/Kyiv: ${key}`,
                            );
                        }
                    }

                    const startsAt = starts.get(key);

                    return startsAt === null ? [] : [{ startsAt, content }];
                },
            );
        }

        schedules.push({
            scheduleDate,
            events,
            observedAt: view.observedAt?.getTime() ?? Date.now(),
            graphs: Object.fromEntries(
                codes.map((code) => [code, readQueueGraph(rows, code)]),
            ),
        });
    }

    return schedules;
}
