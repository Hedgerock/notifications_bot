import path from "path";

import express from "express";

import { checkUpdates } from "./utils/index.js";
import { IntervalTimeConstants } from "./constants/index.js";
import {
    botOnGroupDeleteFunction,
    botOnGroupInitFunction,
    botOnGroupOptionsFunction,
    botOnStartFunction,
    botOnStatusFunction,
    botOnSubscriptionFunction,
    botOnTomorrowStatusFunction,
    botOnUpdateFunction,
} from "./utils/telegramBotUtils/commands/index.js";
import { botCallBackQueryFunction } from "./utils/telegramBotUtils/callbacks/index.js";
import {
    withTelegramErrorBoundary,
    withUserCheck,
} from "./middleware/index.js";
import {
    scheduleNotificationsWorker,
    sessionCleanerWorker,
} from "./workers/index.js";
import { startNotificationWorker } from "./queues/notifications.js";
import { appRouter } from "./routes/appRoutes.js";
import { getHtmlService, getQueue, getScrapper } from "./service/index.js";
import { AppCoreConstants } from "./constants/AppCoreConstantsClass.js";
import { createBackgroundTask } from "./utils/createBackgroundTask.js";

export async function startServer() {
    const server = express();

    if (process.env.NODE_ENV !== "test") {
        /**
         * @implements Startable
         */
        const services = [
            AppCoreConstants,
            getQueue(),
            getScrapper(),
            getHtmlService(),
        ];

        for (const service of services) {
            await service.init();
            await new Promise((res) =>
                setTimeout(
                    res,
                    IntervalTimeConstants.TIME_BETWEEN_SERVICE_INIT_IN_MILLIS,
                ),
            );
        }
    }

    server.use(express.static(path.join(AppCoreConstants.ROOT_DIR, "public")));
    server.use(express.json());

    setInterval(
        createBackgroundTask("checkUpdates", checkUpdates),
        IntervalTimeConstants.HTML_UPDATE_INTERVAL_IN_MILLIS,
    );
    setInterval(
        createBackgroundTask("sessionCleanerWorker", sessionCleanerWorker),
        IntervalTimeConstants.SESSION_CLEANER_TIME_IN_MILLIS,
    );
    setInterval(
        createBackgroundTask(
            "scheduleNotificationsWorker",
            scheduleNotificationsWorker,
        ),
        IntervalTimeConstants.SCHEDULE_NOTIFICATION_TIME_IN_MILLIS,
    );
    startNotificationWorker();

    server.use("", appRouter);

    server.listen(AppCoreConstants.SERVER_PORT_VALUE, async () => {
        console.log(
            `Server running at ${process.env.PROTOCOL || "http"}://${process.env.DOMAIN}:${AppCoreConstants.SERVER_PORT_VALUE}`,
        );

        const bot = AppCoreConstants.TELEGRAM_BOT;

        bot.onText(
            /\/start/,
            withTelegramErrorBoundary(botOnStartFunction, "/start"),
        );
        bot.onText(
            /\/status/,
            withTelegramErrorBoundary(
                withUserCheck(botOnStatusFunction),
                "/status",
            ),
        );
        bot.onText(
            /\/tomorrow/,
            withTelegramErrorBoundary(
                withUserCheck(botOnTomorrowStatusFunction),
                "/tomorrow",
            ),
        );
        bot.onText(
            /\/update/,
            withTelegramErrorBoundary(
                withUserCheck(botOnUpdateFunction),
                "/update",
            ),
        );
        bot.onText(
            /\/subscription/,
            withTelegramErrorBoundary(
                withUserCheck(botOnSubscriptionFunction),
                "/subscription",
            ),
        );
        bot.onText(
            /\/group_init/,
            withTelegramErrorBoundary(
                withUserCheck(botOnGroupInitFunction),
                "/group_init",
            ),
        );
        bot.onText(
            /\/group_delete/,
            withTelegramErrorBoundary(
                withUserCheck(botOnGroupDeleteFunction),
                "/group_delete",
            ),
        );
        bot.onText(
            /\/groups/,
            withTelegramErrorBoundary(
                withUserCheck(botOnGroupOptionsFunction),
                "/groups",
            ),
        );
        bot.on(
            "callback_query",
            withTelegramErrorBoundary(
                botCallBackQueryFunction,
                "callback_query",
                {
                    isCallback: true,
                },
            ),
        );
    });
}

startServer();
