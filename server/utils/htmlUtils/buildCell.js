import { readLightStatus } from "../readLightStatus.js";

/**
 *
 * @param {ValueCell} cell
 * @param {number} cellInd
 * @param {boolean} isCurrentTime
 * @returns {string}
 */
export function buildCell(cell, cellInd, isCurrentTime) {
    const tdCellClassName = `table-row-box__cell ${isCurrentTime ? "table-row-box__cell_current" : ""}`;
    const status = readLightStatus(cell.className);

    if (!status) {
        throw new TypeError(
            `Неизвестный или неоднозначный статус ячейки ${cell.content}`,
        );
    }

    const color = status.color;

    // Keep the existing HTML template unchanged, including its whitespace.
    // prettier-ignore
    return (
        `<td 
            id="cell-${cellInd}" 
            style="background: ${color}" 
            class="${tdCellClassName}"
        >
            ${cell.content}
        </td>`
    );
}
