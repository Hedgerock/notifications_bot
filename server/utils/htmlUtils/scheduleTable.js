import { isRowOfCurrentTime } from "../isRowOfCurrentTime.js";
import { buildCell } from "./buildCell.js";
import { escapeScheduleHtml } from "./schedulePresentation.js";

export function renderScheduleTable(rows, queues, date = new Date()) {
    const codes = [...new Set(queues.map((queue) => String(queue.code)))].sort(
        (a, b) => a.localeCompare(b, "en", { numeric: true }),
    );
    const headings = codes
        .map(
            (code) =>
                `<th scope="col" data-queue-code="${escapeScheduleHtml(code)}"><span class="queue-heading-label">${escapeScheduleHtml(code)}</span></th>`,
        )
        .join("");
    const dataRows = rows.filter((row) => row.time);
    const body = dataRows
        .map((row, index) => {
            const current = isRowOfCurrentTime(row.time, date);
            const cells = codes
                .map((code, column) => {
                    const matches = (row.values ?? []).filter(
                        (cell) => cell.content === code,
                    );

                    if (matches.length > 1) {
                        throw new TypeError(
                            `Неоднозначные данные очереди ${code}`,
                        );
                    }

                    return matches.length
                        ? buildCell(matches[0], column, current)
                        : `<td class="schedule-cell schedule-cell--missing" data-queue-code="${escapeScheduleHtml(code)}" title="Нет данных"><span class="status-chip">нет данных</span></td>`;
                })
                .join("");

            return `<tr id="${current ? "row-selected" : `row-${index}`}"${current ? ' aria-current="time"' : ""}>
            <th scope="row" class="schedule-time${current ? " table-row-box__time_current" : ""}">${escapeScheduleHtml(row.time.replace(/\s*-\s*/, "–"))}</th>${cells}</tr>`;
        })
        .join("");

    return `<table class="schedule-table" id="schedule-table" data-row-count="${dataRows.length}">
        <caption class="sr-only">Опубликованный график: время по Киеву, очереди в столбцах.</caption>
        <thead><tr><th scope="col" class="schedule-time">Время</th>${headings}</tr></thead>
        <tbody>${body}</tbody></table>`;
}
