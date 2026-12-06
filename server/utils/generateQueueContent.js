import { readQueueInterval } from "./readQueueInterval.js";

/**
 *
 * @param {number[][]} queueArr
 * @param {string} code
 * @param {Rows[]} rows
 * @returns {{time: string, value: string[]}[]}
 */
export function generateQueueContent(queueArr, code, rows) {
    return queueArr.map(([start, end]) => {
        if (
            !Number.isInteger(start) ||
            !Number.isInteger(end) ||
            start < 0 ||
            end < start ||
            end >= rows.length
        ) {
            throw new RangeError(
                `Некорректные индексы группы очереди ${code}: ${start}-${end}`,
            );
        }

        const intervals = [];

        for (let index = start; index <= end; index++) {
            const interval = readQueueInterval(rows[index], code);
            const previous = intervals[intervals.length - 1];

            if (
                !interval?.isOutage ||
                (previous && interval.start !== previous.end)
            ) {
                throw new TypeError(
                    `Группа очереди ${code} не является непрерывным диапазоном отключения`,
                );
            }

            intervals.push(interval);
        }

        const first = intervals[0];
        const last = intervals[intervals.length - 1];

        return {
            time: `${first.time.split("-")[0]}-${last.time.split("-")[1]}`,
            value: intervals.map(
                (interval) => `${interval.emoji} ${interval.time}`,
            ),
        };
    });
}
