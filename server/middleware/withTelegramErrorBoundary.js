import { AppCoreConstants } from "../constants/AppCoreConstantsClass.js";

const FAILURE_MESSAGE =
    "Не удалось завершить обработку запроса. Попробуйте позже.";

/**
 * Перехватывает ошибки обработчика и единственной попытки сообщить об отказе.
 * Команды и callback не повторяются автоматически.
 * @param {(...args: any[]) => unknown} handler
 * @param {string} name
 * @param {{isCallback?: boolean}} options
 */
export function withTelegramErrorBoundary(
    handler,
    name,
    { isCallback = false } = {},
) {
    return async (...args) => {
        const [event] = args;

        try {
            await handler(...args);
        } catch (error) {
            console.error(`Ошибка обработчика Telegram ${name}`, error);

            try {
                const bot = AppCoreConstants.TELEGRAM_BOT;

                if (isCallback) {
                    if (event?.id) {
                        await bot.answerCallbackQuery(event.id, {
                            text: FAILURE_MESSAGE,
                            show_alert: true,
                        });
                    }
                } else {
                    const chatId = event?.from?.id ?? event?.chat?.id;

                    if (chatId !== undefined && chatId !== null) {
                        await bot.sendMessage(chatId, FAILURE_MESSAGE);
                    }
                }
            } catch (reportError) {
                console.error(
                    `Не удалось сообщить об ошибке Telegram ${name}`,
                    reportError,
                );
            }
        }
    };
}
