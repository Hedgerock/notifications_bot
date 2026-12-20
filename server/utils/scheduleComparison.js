import { readQueueInterval } from "./readQueueInterval.js";
import { getScheduleClock } from "./scheduleTime.js";

export function readQueueGraph(rows, code) {
    const result = [];
    const intervals = rows
        .map((row) => readQueueInterval(row, code))
        .filter(Boolean)
        .sort((a, b) => a.start - b.start);

    for (const { start, end, status } of intervals) {
        const prev = result.at(-1);

        if (prev && start < prev.end) {
            throw new TypeError(`Перекрывающиеся интервалы очереди ${code}`);
        }

        if (prev && start === prev.end && prev.status === status) {
            prev.end = end;
        } else {
            result.push({ start, end, status });
        }
    }

    return result;
}
export function remainingMinute(date, now = new Date()) {
    const clock = getScheduleClock(now);

    return date < clock.dateKey
        ? Infinity
        : date > clock.dateKey
          ? -1
          : clock.minuteOfDay;
}
export function compareGraphs(before, after, cutoff = -1) {
    const boundaries = [
        ...new Set([...before, ...after].flatMap((x) => [x.start, x.end])),
    ].sort((a, b) => a - b);
    const changes = [];

    for (let i = 0; i < boundaries.length - 1; i++) {
        const start = boundaries[i],
            end = boundaries[i + 1];

        if (end <= cutoff) {
            continue;
        }

        const oldStatus =
            before.find((x) => x.start <= start && x.end >= end)?.status ??
            null;
        const newStatus =
            after.find((x) => x.start <= start && x.end >= end)?.status ?? null;

        if (oldStatus === newStatus) {
            continue;
        }

        const previous = changes.at(-1);

        if (
            previous &&
            previous.end === start &&
            previous.before === oldStatus &&
            previous.after === newStatus
        ) {
            previous.end = end;
        } else {
            changes.push({ start, end, before: oldStatus, after: newStatus });
        }
    }

    return changes;
}
export function displayTime(minute) {
    if (minute === 1440) {
        return "24:00";
    }

    return `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}
export const statusNames = Object.freeze({
    ENABLE: "🟢 Есть свет",
    PROBABLY: "🟠 Электроснабжение возможно",
    POSSIBLE_OUTAGE: "🟡 Возможное отключение",
    OFF: "🔴 Плановое отключение",
    SURE_OFF: "⛔ Дополнительное отключение",
});
export const statusText = (status) => statusNames[status] ?? "Нет данных";
export const rangeText = (segment) =>
    `${displayTime(segment.start)}–${displayTime(segment.end)}`;

export const shortStatusNames = Object.freeze({
    ENABLE: "🟢 свет",
    PROBABLY: "🟠 возможно",
    POSSIBLE_OUTAGE: "🟡 риск",
    OFF: "🔴 план",
    SURE_OFF: "⛔ доп.",
});
export const shortStatusText = (status) =>
    shortStatusNames[status] ?? "Нет данных";
export function scheduleLine(segment) {
    return {
        text: `${rangeText(segment)}  ${statusText(segment.status)}`,
        compactText: `${rangeText(segment)}  ${shortStatusText(segment.status)}`,
        statuses: [segment.status],
    };
}
