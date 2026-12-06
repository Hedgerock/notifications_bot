import { sendRequestedSchedule } from "./utils/sendRequestedSchedule.js";

export async function botOnTomorrowStatusFunction(msg) {
    return sendRequestedSchedule(msg, { isTomorrowContent: true });
}
