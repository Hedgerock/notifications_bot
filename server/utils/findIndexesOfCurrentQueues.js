import { readQueueInterval } from "./readQueueInterval.js";

/**
 * @param {Rows[]} tempRows
 * @param {string[]} queuesCodes Сохранён для совместимости сигнатуры.
 * @param {string} currentValue
 * @returns {number[][]} Включительные индексы непрерывных групп отключений.
 */
export function findIndexesOfCurrentQueues(
    tempRows,
    queuesCodes,
    currentValue,
) {
    const groups = [];
    let start = -1;
    let end = -1;
    let previousEnd = null;

    const closeGroup = () => {
        if (start >= 0) {
            groups.push([start, end]);
        }

        start = -1;
        end = -1;
        previousEnd = null;
    };

    tempRows.forEach((row, index) => {
        const interval = readQueueInterval(row, currentValue);

        if (!interval?.isOutage) {
            closeGroup();

            return;
        }

        if (start >= 0 && interval.start !== previousEnd) {
            closeGroup();
        }

        if (start < 0) {
            start = index;
        }

        end = index;
        previousEnd = interval.end;
    });

    closeGroup();

    return groups;
}
