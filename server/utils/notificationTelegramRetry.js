import { classifyTelegramError } from "./telegramDelivery.js";

const maxAttempts = 3;
const maxTimerDelay = 2_147_483_647;

function retryDelay(failure) {
    const delay = failure.retryAfterSeconds * 1000;

    return failure.category === "rate_limit" &&
        failure.retryAfterSeconds !== null &&
        Number.isSafeInteger(delay) &&
        delay > 0 &&
        delay <= maxTimerDelay
        ? delay
        : null;
}

/** Only a confirmed 429 can repeat the current part in this invocation. */
export async function sendNotificationParts(
    bot,
    recipientId,
    parts,
    {
        canWait = () => false,
        revalidate = async () => ({
            allowed: false,
            reason: "retry_not_configured",
        }),
    } = {},
) {
    const results = [];
    let firstError;
    let stoppedReason;

    for (const [index, part] of parts.entries()) {
        if (!stoppedReason && !canWait(0)) {
            stoppedReason = "expired_before_send";
        }

        if (stoppedReason) {
            results.push({
                part,
                status: "skipped",
                ok: false,
                rejected: true,
                attempts: 0,
                reason: stoppedReason,
                number: index + 1,
            });
            continue;
        }

        let attempts = 0;
        let lastError;
        let failure;
        let retryStoppedReason;
        let preserveState = false;
        let result;
        const delaysMs = [];

        while (attempts < maxAttempts) {
            attempts++;

            try {
                const message = await bot.sendMessage(recipientId, part.text, {
                    parse_mode: "HTML",
                });

                result = {
                    part,
                    status: "sent",
                    ok: true,
                    rejected: false,
                    attempts,
                    number: index + 1,
                    messageId: message?.message_id ?? null,
                    ...(delaysMs.length ? { delaysMs } : {}),
                };
                break;
            } catch (error) {
                lastError = error;
                failure = classifyTelegramError(error);
            }

            if (failure.category !== "rate_limit") {
                break;
            }

            const delay = retryDelay(failure);

            if (attempts === maxAttempts) {
                retryStoppedReason = "attempts_exhausted";
                break;
            }

            if (delay === null) {
                retryStoppedReason = "invalid_retry_after";
                break;
            }

            if (!canWait(delay)) {
                retryStoppedReason = "retry_window_closed";
                break;
            }

            delaysMs.push(delay);
            await new Promise((resolve) => setTimeout(resolve, delay));

            try {
                const verdict = await revalidate();

                if (!verdict.allowed) {
                    retryStoppedReason = verdict.reason;
                    preserveState = verdict.preserveState === true;

                    if (preserveState) {
                        lastError = Object.assign(
                            new Error(
                                "Notification delivery state changed during retry",
                                { cause: lastError },
                            ),
                            { code: "NOTIFICATION_RETRY_STATE_CHANGED" },
                        );
                    }

                    break;
                }

                if (!canWait(0)) {
                    retryStoppedReason = "retry_window_closed";
                    break;
                }
            } catch (error) {
                lastError = error;
                retryStoppedReason = "retry_preflight_failed";
                preserveState = true;
                break;
            }
        }

        if (!result) {
            firstError ??= lastError;
            result = {
                part,
                status: failure.status,
                ok: false,
                rejected: failure.status === "rejected",
                attempts,
                number: index + 1,
                failure,
                ...(retryStoppedReason ? { retryStoppedReason } : {}),
                ...(preserveState ? { preserveState: true } : {}),
                ...(delaysMs.length ? { delaysMs } : {}),
            };
            stoppedReason =
                failure.category === "rate_limit" ? "rate_limit" : undefined;
        }

        results.push(result);
    }

    return { results, firstError };
}

/** Serializable, bounded diagnostics; excludes text and raw SDK exceptions. */
export function notificationPartReceipt(result) {
    const {
        number: part,
        status,
        attempts,
        messageId,
        failure,
        reason,
        retryStoppedReason,
        delaysMs,
    } = result;

    return {
        part,
        status,
        attempts,
        ...(messageId !== undefined ? { messageId } : {}),
        ...(failure ? { failure } : {}),
        ...(reason ? { reason } : {}),
        ...(retryStoppedReason ? { retryStoppedReason } : {}),
        ...(delaysMs ? { delaysMs } : {}),
    };
}
