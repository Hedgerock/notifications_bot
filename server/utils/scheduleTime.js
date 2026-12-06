const scheduleFormatter = new Intl.DateTimeFormat("en", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});

export function getScheduleClock(date = new Date()) {
    const parts = Object.fromEntries(
        scheduleFormatter
            .formatToParts(date)
            .filter((part) => part.type !== "literal")
            .map((part) => [part.type, Number(part.value)]),
    );
    const { year, month, day, hour, minute } = parts;
    const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

    return {
        year,
        month,
        day,
        hour,
        minute,
        minuteOfDay: hour * 60 + minute,
        dateKey,
    };
}

export function getScheduleDate(date = new Date(), dayOffset = 0) {
    const clock = getScheduleClock(date);

    if (dayOffset === 0) {
        return clock.dateKey;
    }

    if (!Number.isInteger(dayOffset)) {
        throw new TypeError(
            "Смещение календарного дня должно быть целым числом",
        );
    }

    return new Date(
        Date.UTC(clock.year, clock.month - 1, clock.day + dayOffset),
    )
        .toISOString()
        .slice(0, 10);
}

export function getScheduleIndexes(rows, date = new Date()) {
    const { minuteOfDay } = getScheduleClock(date);
    let activeIndex = -1;
    let nextIndex = -1;

    rows.forEach((row, index) => {
        if (!row.time) {
            return;
        }

        const { start, end } = parseScheduleInterval(row.time);

        if (activeIndex < 0 && minuteOfDay >= start && minuteOfDay < end) {
            activeIndex = index;
        }

        if (nextIndex < 0 && end > start && start > minuteOfDay) {
            nextIndex = index;
        }
    });

    return {
        activeIndex,
        nextIndex,
        remainingIndex: activeIndex >= 0 ? activeIndex : nextIndex,
    };
}

/**
 * Начало относится к дате графика; конец после полуночи может превышать 1440.
 * @returns {{start: number, end: number}}
 */
export function parseScheduleInterval(time) {
    const match =
        typeof time === "string"
            ? time.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/)
            : null;

    if (!match) {
        throw new TypeError(`Некорректный интервал графика: ${time}`);
    }

    const [startHour, startMinute, endHour, endMinute] = match
        .slice(1)
        .map(Number);

    if (
        startHour > 23 ||
        startMinute > 59 ||
        endHour > 24 ||
        endMinute > 59 ||
        (endHour === 24 && endMinute !== 0)
    ) {
        throw new TypeError(`Некорректный интервал графика: ${time}`);
    }

    const start = startHour * 60 + startMinute;
    let end = endHour * 60 + endMinute;

    if (end < start) {
        end += 1440;
    }

    return { start, end };
}
