import { getScheduleClock, parseScheduleInterval } from "./scheduleTime.js";

/**
 *
 * @param {string | null} time
 * @param {Date} [date]
 * @returns {boolean}
 */
export function isRowOfCurrentTime(time, date = new Date()) {
    if (!time) {
        return false;
    }

    const { start, end } = parseScheduleInterval(time);
    const { minuteOfDay } = getScheduleClock(date);

    return minuteOfDay >= start && minuteOfDay < end;
}
