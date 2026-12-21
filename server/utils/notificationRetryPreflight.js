import { getNotificationSchedules } from "../workers/utils/getNotificationSchedules.js";
import { isInNotificationWindow } from "./notificationTime.js";
import { remainingMinute } from "./scheduleComparison.js";
import {
    notificationBlock,
    notificationOperations,
} from "./notificationUpdates.js";
import { buildTelegramMessages } from "./telegramMessages.js";

export function sameRecipientSettings(previous, latest) {
    return (
        Boolean(latest) &&
        JSON.stringify([
            previous.notificationFor,
            previous.userId,
            previous.groupId,
            previous.timeBeforeNotify,
            previous.queues.map((q) => q.code).sort(),
        ]) ===
            JSON.stringify([
                latest.notificationFor,
                latest.userId,
                latest.groupId,
                latest.timeBeforeNotify,
                latest.queues.map((q) => q.code).sort(),
            ])
    );
}

export function notificationRetryFits(
    operations,
    options,
    scheduleDate,
    delay,
) {
    const future = new Date(Date.now() + delay);

    return operations.every((operation) =>
        operation.kind === "initial"
            ? isInNotificationWindow(
                  operation.startsAt,
                  future,
                  options.timeBeforeNotify,
              )
            : operation.changes.some(
                  (change) =>
                      change.end > remainingMinute(scheduleDate, future),
              ),
    );
}

/** Validate the already reserved plan; never acquire a new operation on a retry. */
export async function revalidateNotificationRetry({
    service,
    scrapper,
    fields,
    options,
    context,
    accepted,
    parts,
    title,
}) {
    const view = await scrapper.getScheduleView();
    const baseline = await service.getScheduleBaseline(context);

    for (const operation of accepted) {
        const state = await service.getDeliveryState(operation);

        if (state?.status !== "sending") {
            return {
                allowed: false,
                reason: "delivery_state_changed",
                preserveState: true,
            };
        }
    }

    const latest = await service.getCurrentRecipient(fields);

    if (!sameRecipientSettings(options, latest)) {
        return { allowed: false, reason: "settings_changed" };
    }

    const schedule = getNotificationSchedules(view, latest.queues).find(
        (item) => item.scheduleDate === fields.schedule_date,
    );

    if (!schedule) {
        return { allowed: false, reason: "date_unavailable" };
    }

    const current = notificationOperations(service, latest, schedule, baseline);
    const operations = accepted.map((original) =>
        current.operations.find((op) => op.id === original.id),
    );

    if (
        operations.some((op) => !op) ||
        JSON.stringify(current.context.graphs) !==
            JSON.stringify(context.graphs)
    ) {
        return { allowed: false, reason: "schedule_changed" };
    }

    const freshParts = buildTelegramMessages(
        title,
        operations.map(notificationBlock),
    );

    if (JSON.stringify(freshParts) !== JSON.stringify(parts)) {
        return { allowed: false, reason: "message_changed" };
    }

    scrapper.assertScheduleViewCurrent(view);

    return { allowed: true };
}
