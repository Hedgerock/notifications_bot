const scheduleFormatter = new Intl.DateTimeFormat("en", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
});

export function getScheduleClock(date = new Date()) {
    const parts = Object.fromEntries(scheduleFormatter.formatToParts(date)
        .filter(part => part.type !== "literal")
        .map(part => [part.type, Number(part.value)]));
    const {year, month, day, hour, minute} = parts;
    const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return {year, month, day, hour, minute, minuteOfDay: hour * 60 + minute, dateKey};
}

export function getScheduleDate(date = new Date()) {
    return getScheduleClock(date).dateKey;
}

/**
 * Начало относится к дате графика; конец после полуночи может превышать 1440.
 * @returns {{start: number, end: number}}
 */
export function parseScheduleInterval(time) {
    const match = typeof time === "string"
        ? time.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/)
        : null;
    if (!match) {
        throw new TypeError(`Некорректный интервал графика: ${time}`);
    }

    const [startHour, startMinute, endHour, endMinute] = match.slice(1).map(Number);
    if (startHour > 23 || startMinute > 59 || endHour > 24 || endMinute > 59 ||
        (endHour === 24 && endMinute !== 0)) {
        throw new TypeError(`Некорректный интервал графика: ${time}`);
    }

    const start = startHour * 60 + startMinute;
    let end = endHour * 60 + endMinute;
    if (end < start) end += 1440;
    return {start, end};
}
