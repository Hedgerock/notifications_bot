import { sendRequestedSchedule } from "./utils/sendRequestedSchedule.js";

export async function botOnStatusFunction(
    msg,
    { withGroupNotification = true } = {},
) {
    return sendRequestedSchedule(msg, { withGroupNotification });
}
