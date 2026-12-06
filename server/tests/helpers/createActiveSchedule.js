import { getScheduleDate } from "../../utils/scheduleTime.js";

export function createActiveSchedule(rows, tomorrowRows = null, snapshot = {}) {
    return {
        schemaVersion: 1,
        revision: "fixture",
        snapshot: {
            schemaVersion: 1,
            scheduleDate: getScheduleDate(),
            fetchedAt: new Date().toISOString(),
            rows,
            tomorrowRows,
            ...snapshot,
        },
    };
}
