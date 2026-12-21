import { LightStatus } from "../../constants/index.js";
import { readLightStatus } from "../readLightStatus.js";
import {
    escapeScheduleHtml,
    scheduleStatusLabels,
} from "./schedulePresentation.js";

export function buildCell(cell, cellInd, isCurrentTime) {
    const status = readLightStatus(cell.className);

    if (!status) {
        throw new TypeError(
            `Неизвестный или неоднозначный статус ячейки ${cell.content}`,
        );
    }

    const code = Object.keys(LightStatus).find(
        (key) => LightStatus[key] === status,
    );
    const labels = scheduleStatusLabels[code];
    const queueCode = escapeScheduleHtml(cell.content);

    return `<td class="schedule-cell${isCurrentTime ? " schedule-cell--current" : ""}"
        data-queue-code="${queueCode}" data-status="${code}" data-column="${cellInd}"
        style="--status-color: ${status.color}" title="${escapeScheduleHtml(labels.label)}">
        <span class="status-chip"><span class="status-dot" aria-hidden="true"></span>
        <span aria-hidden="true">${escapeScheduleHtml(labels.shortLabel)}</span>
        <span class="sr-only">${escapeScheduleHtml(labels.label)}</span></span></td>`;
}
