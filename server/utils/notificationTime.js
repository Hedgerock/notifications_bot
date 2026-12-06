import { getScheduleClock, parseScheduleInterval } from "./scheduleTime.js";

/** Начало интервала в UTC; null для пустого или несуществующего местного времени. */
export function getNotificationStart(scheduleDate, range) {
    if (
        typeof scheduleDate !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(scheduleDate)
    ) {
        throw new TypeError("Некорректная дата графика");
    }

    const midnight = Date.parse(`${scheduleDate}T00:00:00.000Z`);

    if (
        !Number.isFinite(midnight) ||
        new Date(midnight).toISOString().slice(0, 10) !== scheduleDate
    ) {
        throw new TypeError("Некорректная дата графика");
    }

    const { start, end } = parseScheduleInterval(range);

    if (start === end) {
        return null;
    }

    const wallTime = midnight + start * 60_000;
    const offsets = new Set();

    for (const hours of [-36, 0, 36]) {
        const sample = wallTime + hours * 3_600_000;
        const clock = getScheduleClock(new Date(sample));
        const localTime = Date.parse(
            `${clock.dateKey}T${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}:00.000Z`,
        );

        offsets.add(localTime - sample);
    }

    const matches = [];

    for (const offset of offsets) {
        const candidate = wallTime - offset;
        const clock = getScheduleClock(new Date(candidate));

        if (clock.dateKey === scheduleDate && clock.minuteOfDay === start) {
            matches.push(candidate);
        }
    }

    return matches.length ? Math.min(...matches) : null;
}

export function isInNotificationWindow(startsAt, now, timeBeforeNotify) {
    if (!Number.isFinite(timeBeforeNotify) || timeBeforeNotify <= 0) {
        throw new RangeError(
            "Время уведомления должно быть положительным числом минут",
        );
    }

    const remaining = startsAt - now.getTime();

    return (
        Number.isFinite(startsAt) &&
        remaining > 0 &&
        remaining <= timeBeforeNotify * 60_000
    );
}
