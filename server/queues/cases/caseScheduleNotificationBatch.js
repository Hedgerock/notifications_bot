import * as services from "../../service/index.js";
import { AppCoreConstants } from "../../constants/AppCoreConstantsClass.js";
import { getNotificationSchedules } from "../../workers/utils/getNotificationSchedules.js";
import {
    notificationBlock,
    notificationOperations,
} from "../../utils/notificationUpdates.js";
import { buildTelegramMessages } from "../../utils/telegramMessages.js";
import {
    notificationPartReceipt,
    sendNotificationParts,
} from "../../utils/notificationTelegramRetry.js";
import {
    notificationRetryFits,
    revalidateNotificationRetry,
    sameRecipientSettings,
} from "../../utils/notificationRetryPreflight.js";

export async function caseScheduleNotificationBatch(
    job,
    { beforeReservation = async () => {} } = {},
) {
    const fields = job.data.currentFields,
        service = services.notificationService;

    if (
        !Array.isArray(fields.operations) ||
        !fields.operations.length ||
        fields.operations.length > 3
    ) {
        throw new TypeError("Invalid notification batch");
    }

    const scrapper = services.getScrapper(),
        view = await scrapper.getScheduleView();
    const options = await service.getCurrentRecipient(fields);

    if (!options) {
        return { status: "obsolete", reason: "recipient_inactive" };
    }

    const requested = new Set(fields.operations.map((op) => op.code));

    if (!options.queues.some((queue) => requested.has(queue.code))) {
        return { status: "obsolete", reason: "queues_changed" };
    }

    const schedule = getNotificationSchedules(view, options.queues).find(
        (s) => s.scheduleDate === fields.schedule_date,
    );

    if (!schedule) {
        return { status: "obsolete", reason: "date_unavailable" };
    }

    const probe = notificationOperations(service, options, schedule, null);
    const baseline = await service.getScheduleBaseline(probe.context);
    const { context, operations } = notificationOperations(
        service,
        options,
        schedule,
        baseline,
    );
    const candidates = operations.filter((op) => requested.has(op.code));

    if (!candidates.length) {
        return { status: "obsolete", reason: "no_current_operation" };
    }

    let accepted = [];
    const expiredCodes = [];
    const pending = [];

    for (const operation of candidates) {
        if (await service.getDeliveryState(operation)) {
            continue;
        }

        if (
            operation.kind === "initial" &&
            (await service.isLegacyEventSent(operation))
        ) {
            await beforeReservation();
            await service.beginDelivery(operation, true);
            await service.commitScheduleBaseline(context, [], true);
            continue;
        }

        pending.push(operation);
    }

    if (!pending.length) {
        return { status: "suppressed" };
    }

    await beforeReservation();
    const latest = await service.getCurrentRecipient(fields);

    if (!sameRecipientSettings(options, latest)) {
        return { status: "obsolete", reason: "settings_changed" };
    }

    for (const operation of pending) {
        const current = notificationOperations(
            service,
            options,
            schedule,
            baseline,
        ).operations.find((op) => op.id === operation.id);

        if (!current) {
            expiredCodes.push(operation.code);
            continue;
        }

        scrapper.assertScheduleViewCurrent(view);

        if (await service.beginDelivery(current)) {
            accepted.push(current);
        }
    }

    // A Redis acknowledgement may arrive after the operation has expired.
    // No Telegram call has started: record a known preflight rejection, not an unknown delivery.
    while (accepted.length) {
        const current = new Map(
            notificationOperations(
                service,
                options,
                schedule,
                baseline,
            ).operations.map((op) => [op.id, op]),
        );
        const expired = accepted.filter((op) => !current.has(op.id));

        if (!expired.length) {
            accepted = accepted.map((op) => current.get(op.id));
            break;
        }

        for (const operation of expired) {
            await service.finishDelivery(operation, "rejected", {
                source: "preflight",
                reason: "expired_before_send",
                sentParts: 0,
                totalParts: 0,
            });
            expiredCodes.push(operation.code);
        }

        accepted = accepted.filter((op) => current.has(op.id));
    }

    if (!accepted.length) {
        return expiredCodes.length
            ? {
                  status: "obsolete",
                  reason: "expired_before_send",
                  queues: expiredCodes,
              }
            : { status: "suppressed" };
    }

    const title = `${accepted.some((op) => op.kind === "change") ? "Изменения графика" : "Напоминание об отключениях"} · ${schedule.scheduleDate}`;
    const parts = buildTelegramMessages(title, accepted.map(notificationBlock));
    const { results, firstError } = await sendNotificationParts(
        AppCoreConstants.TELEGRAM_BOT,
        context.recipientId,
        parts,
        {
            canWait: (delay) =>
                notificationRetryFits(
                    accepted,
                    options,
                    schedule.scheduleDate,
                    delay,
                ),
            revalidate: () =>
                revalidateNotificationRetry({
                    service,
                    scrapper,
                    fields,
                    options,
                    context,
                    accepted,
                    parts,
                    title,
                }),
        },
    );

    if (results.some((result) => result.preserveState)) {
        throw firstError;
    }

    const confirmed = accepted.filter((op) =>
        results
            .filter((result) => result.part.queueCodes.includes(op.code))
            .every((result) => result.ok),
    );

    if (confirmed.length) {
        await service.commitScheduleBaseline(context, confirmed);
    }

    for (const op of accepted) {
        const relevant = results.filter((result) =>
            result.part.queueCodes.includes(op.code),
        );
        const sent = relevant.filter((result) => result.ok).length;
        const status =
            sent === relevant.length
                ? "sent"
                : sent === 0 && relevant.every((result) => result.rejected)
                  ? "rejected"
                  : "unknown";

        await service.finishDelivery(op, status, {
            sentParts: sent,
            totalParts: relevant.length,
            parts: relevant.map(notificationPartReceipt),
        });
    }

    if (firstError) {
        throw firstError;
    }

    return {
        status: results.every((result) => result.ok)
            ? "sent"
            : results.some((result) => result.ok)
              ? "partial"
              : "obsolete",
        parts: parts.length,
        sentParts: results.filter((result) => result.ok).length,
        deliveryParts: results.map(notificationPartReceipt),
        queues: confirmed.map((op) => op.code),
        ...(expiredCodes.length ? { expiredCodes } : {}),
    };
}
