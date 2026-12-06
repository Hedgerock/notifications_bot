import { getScheduleClock, parseScheduleInterval } from "./scheduleTime.js";

/**
 *
 * @param {Date} date
 * @param {string} timeStr - format hh:mm-hh:mm
 * @returns {number}
 */
export function minutesUntil(date, timeStr) {
    const { minuteOfDay } = getScheduleClock(date);
    const { start } = parseScheduleInterval(timeStr);

    return start - minuteOfDay;
}
