import { LightStatus } from "../../constants/index.js";
import {
    displayTime,
    shortStatusNames,
    statusNames,
} from "../scheduleComparison.js";
import { getScheduleClock } from "../scheduleTime.js";

export const escapeScheduleHtml = (value) =>
    String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
const withoutEmoji = (value) => value.slice(value.indexOf(" ") + 1);

export const scheduleStatusLabels = Object.fromEntries(
    Object.keys(LightStatus).map((code) => [
        code,
        {
            label: withoutEmoji(statusNames[code]),
            shortLabel: withoutEmoji(shortStatusNames[code]),
        },
    ]),
);
export function fetchedAtLabel(value) {
    const date = new Date(value);

    return typeof value === "string" && Number.isFinite(date.getTime())
        ? `Получен в ${displayTime(getScheduleClock(date).minuteOfDay)}`
        : "Время получения не указано";
}
