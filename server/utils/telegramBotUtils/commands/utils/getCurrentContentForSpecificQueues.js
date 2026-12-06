import { getTimes } from "./getTimes.js";
import { getQueue } from "../../../../service/index.js";
import { readQueueGraph, scheduleLine } from "../../../scheduleComparison.js";
import { getScheduleDate } from "../../../scheduleTime.js";
import { buildTelegramMessages } from "../../../telegramMessages.js";

export async function getCurrentContentForSpecificQueues(
    targetQueues,
    options = {
        isTomorrowContent: false,
        isResponseRequired: true,
        messageType: "info",
    },
) {
    const { isTomorrowContent = false, isResponseRequired = true } = options;

    if (isResponseRequired && !targetQueues.length) {
        return {
            messages: [
                "Очереди не выбраны. Выберите очереди для получения графика.",
            ],
            times: {},
            startIndex: {},
            actualQueuesKeys: [],
        };
    }

    const { startIndex, actualQueuesKeys, actualSelectedRows } =
        await getQueue().getInvolvedQueues(isTomorrowContent);
    const times = getTimes(startIndex, actualQueuesKeys, actualSelectedRows);

    if (!isResponseRequired) {
        return { times, startIndex };
    }

    const blocks = targetQueues.map((queue) => ({
        code: queue.code,
        lines: readQueueGraph(actualSelectedRows, queue.code).map(scheduleLine),
    }));
    const date = getScheduleDate(new Date(), isTomorrowContent ? 1 : 0)
        .split("-")
        .reverse()
        .join(".");
    const messages = buildTelegramMessages(
        `${isTomorrowContent ? "Завтра" : "Сегодня"} · ${date}`,
        blocks,
    ).map((part) => part.text);

    return {
        messages,
        times,
        startIndex,
        actualQueuesKeys: Object.keys(times),
    };
}
