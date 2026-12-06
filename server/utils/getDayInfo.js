import { DAYS } from "../constants/index.js";
import { getScheduleClock } from "./scheduleTime.js";

export function getDayInfo(isTomorrow = false, date = new Date()) {
    const current = getScheduleClock(date);
    const calendar = new Date(
        Date.UTC(
            current.year,
            current.month - 1,
            current.day + (isTomorrow ? 1 : 0),
        ),
    );
    const day = DAYS[calendar.getUTCDay()];
    const modifiedDate = String(calendar.getUTCDate()).padStart(2, "0");
    const modifiedMonth = String(calendar.getUTCMonth() + 1).padStart(2, "0");
    const year = calendar.getUTCFullYear();

    return {
        day,
        modifiedDate,
        modifiedMonth,
        year,
    };
}
