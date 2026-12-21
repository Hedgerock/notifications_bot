import { clients } from "../constants/index.js";
import { getHtmlService } from "../service/index.js";
import { isScheduleUnavailable, writeScheduleEvent } from "./scheduleEvents.js";

let pending;
let lastUpdateFailed = false;

function broadcast(payload) {
    for (const res of [...clients]) {
        if (res.destroyed || res.writableEnded) {
            continue;
        }

        try {
            writeScheduleEvent(res, payload);
        } catch (error) {
            console.error(
                "Не удалось отправить обновление графика клиенту",
                error,
            );
        }
    }
}

async function publishUpdate() {
    try {
        const { html, status, heading, dateKey, fetchedAt } =
            await getHtmlService().invalidateHtmlContent();

        if (status || lastUpdateFailed || clients.some(isScheduleUnavailable)) {
            broadcast({ available: true, html, heading, dateKey, fetchedAt });
        }

        lastUpdateFailed = false;
    } catch (error) {
        lastUpdateFailed = true;
        console.error("Не удалось обновить график для веб-страницы", error);
        broadcast({
            available: false,
            message:
                "Не удалось обновить график. Актуальные данные недоступны.",
        });
    }
}

export function checkUpdates() {
    if (!pending) {
        pending = publishUpdate().finally(() => {
            pending = null;
        });
    }

    return pending;
}
