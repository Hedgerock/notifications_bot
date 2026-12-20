import * as services from "../../service/index.js";
import { AppCoreConstants } from "../../constants/AppCoreConstantsClass.js";
import { getNotificationSchedules } from "../../workers/utils/getNotificationSchedules.js";
import {
    notificationBlock,
    notificationOperations,
} from "../../utils/notificationUpdates.js";
import { buildTelegramMessages } from "../../utils/telegramMessages.js";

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

    if (
        !latest ||
        latest.userId !== options.userId ||
        latest.timeBeforeNotify !== options.timeBeforeNotify ||
        latest.queues
            .map((queue) => queue.code)
            .sort()
            .join(",") !==
            options.queues
                .map((queue) => queue.code)
                .sort()
                .join(",")
    ) {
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
    const results = [];
    let firstError;

    for (const part of parts) {
        try {
            const message = await AppCoreConstants.TELEGRAM_BOT.sendMessage(
                context.recipientId,
                part.text,
                { parse_mode: "HTML" },
            );

            results.push({ part, ok: true, messageId: message?.message_id });
        } catch (error) {
            firstError ??= error;
            results.push({
                part,
                ok: false,
                rejected:
                    error?.code === "ETELEGRAM" &&
                    error?.response?.body?.ok === false,
            });
        }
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
        });
    }

    if (firstError) {
        throw firstError;
    }

    return {
        status: "sent",
        parts: parts.length,
        queues: confirmed.map((op) => op.code),
        ...(expiredCodes.length ? { expiredCodes } : {}),
    };
}
