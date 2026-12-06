import { LightStatus } from "../constants/index.js";
import { parseScheduleInterval } from "./scheduleTime.js";

/**
 * Читает одну ячейку очереди в непустом интервале.
 * Строка без времени и интервал нулевой длины не участвуют в группировке.
 * @param {Rows} row
 * @param {string} code
 * @returns {{start: number, end: number, time: string, status: string, emoji: string, isOutage: boolean} | null}
 */
export function readQueueInterval(row, code) {
    if (!row?.time) {
        return null;
    }

    const { start, end } = parseScheduleInterval(row.time);

    if (start === end) {
        return null;
    }

    const cells = Array.isArray(row.values)
        ? row.values.filter((cell) => cell?.content === code)
        : [];

    if (
        cells.length !== 1 ||
        typeof cells[0].className !== "string" ||
        !cells[0].className.trim()
    ) {
        throw new TypeError(
            `Неполные или неоднозначные данные очереди ${code} в интервале ${row.time}`,
        );
    }

    const classes = new Set(cells[0].className.trim().split(/\s+/));
    const statuses = Object.values(LightStatus).filter(
        (status) =>
            typeof status.selector === "string" &&
            status.selector.length > 0 &&
            classes.has(status.selector),
    );

    if (new Set(statuses.map((status) => status.selector)).size !== 1) {
        throw new TypeError(
            `Неизвестный или неоднозначный статус очереди ${code} в интервале ${row.time}`,
        );
    }

    const status = statuses[0];
    const time = row.time
        .split("-")
        .map((part) => part.trim())
        .join("-");

    return {
        start,
        end,
        time,
        status: Object.keys(LightStatus).find(
            (key) => LightStatus[key] === status,
        ),
        emoji: status.emoji,
        isOutage: status.selector !== LightStatus.ENABLE.selector,
    };
}
