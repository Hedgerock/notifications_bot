import { createHash } from "node:crypto";

import {
    createNotificationEvent,
    normalizeTelegramId,
} from "./notificationEvent.js";
import {
    compareGraphs,
    rangeText,
    remainingMinute,
    scheduleLine,
    shortStatusText,
    statusText,
} from "./scheduleComparison.js";
import { parseScheduleInterval } from "./scheduleTime.js";

export const notificationHash = (value) =>
    createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function scheduleContext(options, schedule) {
    const recipientId = normalizeTelegramId(
        options.notificationFor === "group" ? options.groupId : options.userId,
    );
    const digest = notificationHash([
        2,
        options.notificationFor,
        recipientId,
        schedule.scheduleDate,
    ]);
    const graphs = Object.fromEntries(
        options.queues.map((q) => {
            const graph = schedule.graphs[q.code];

            if (!Array.isArray(graph)) {
                throw new TypeError(`Missing typed graph ${q.code}`);
            }

            return [q.code, graph];
        }),
    );

    return {
        stateKey: `notification:baseline:v2:${digest}`,
        recipientId,
        recipientType: options.notificationFor,
        scheduleDate: schedule.scheduleDate,
        observedAt: schedule.observedAt,
        graphs,
        graphHashes: Object.fromEntries(
            Object.entries(graphs).map(([code, graph]) => [
                code,
                notificationHash(graph),
            ]),
        ),
    };
}
export function notificationOperations(service, options, schedule, baseline) {
    const context = scheduleContext(options, schedule),
        operations = [];
    const fields = {
        user_id: options.userId,
        group_id: options.groupId,
        notification_for: options.notificationFor,
        schedule_date: schedule.scheduleDate,
    };
    const cutoff = remainingMinute(schedule.scheduleDate);

    for (const queue of options.queues) {
        const code = queue.code,
            graph = context.graphs[code],
            before = baseline?.queues[code];
        const changes = before
            ? compareGraphs(before.graph, graph, cutoff)
            : [];
        let operation;

        if (changes.length) {
            // Time limits the displayed difference, but cannot create a new delivery attempt.
            const identityChanges = compareGraphs(before.graph, graph);
            const identity = (items) => {
                const digest = notificationHash([
                    2,
                    context.stateKey,
                    code,
                    before.version,
                    items,
                ]);

                return {
                    id: `change-v2-${digest}`,
                    stateKey: `notification:delivery:v2:${digest}`,
                };
            };
            const { id, stateKey } = identity(identityChanges);
            const previousIdentities = [];

            for (
                let index = 1;
                index < identityChanges.length &&
                identityChanges[index - 1].end <= cutoff;
                index++
            ) {
                previousIdentities.push(identity(identityChanges.slice(index)));
            }

            operation = {
                id,
                stateKey,
                kind: "change",
                code,
                beforeVersion: before.version,
                changes,
                graph,
                previousIdentities,
                reservation: {
                    stateKey: `notification:changes:v3:${notificationHash([3, context.stateKey, code, before.version])}`,
                    scheduleDate: schedule.scheduleDate,
                    changes: identityChanges,
                },
            };
        } else {
            const selected = service.getQueuesForWorkAndCodes(
                [queue],
                schedule.events,
                options.timeBeforeNotify,
            ).finalQueues[0];

            if (!selected) {
                continue;
            }

            const event = createNotificationEvent(fields, selected);

            if (before?.announced?.[event.id]) {
                continue;
            }

            operation = {
                ...event,
                kind: "initial",
                code,
                graph,
                content: selected.content,
                beforeVersion: before?.version ?? null,
                changes: [],
            };
        }

        operation.announcedIds = (schedule.events[code] ?? [])
            .filter((event) => {
                if (operation.kind === "initial") {
                    return event.content.time === operation.content.time;
                }

                const span = parseScheduleInterval(event.content.time);

                return changes.some(
                    (change) =>
                        change.start < span.end && change.end > span.start,
                );
            })
            .map(
                (event) =>
                    createNotificationEvent(fields, {
                        code,
                        content: event.content,
                    }).id,
            );
        operations.push(operation);
    }

    return { context, operations };
}
export function notificationBlock(operation) {
    if (operation.kind === "change") {
        return {
            code: operation.code,
            lines: operation.changes.map((change) => ({
                text: `${rangeText(change)}: ${statusText(change.before)} → ${statusText(change.after)}`,
                compactText: `${rangeText(change)}: ${shortStatusText(change.before)} → ${shortStatusText(change.after)}`,
                statuses: [change.before, change.after],
                emphasis: true,
            })),
        };
    }

    const span = parseScheduleInterval(operation.content.time);
    const lines = operation.graph
        .filter(
            (segment) => segment.start < span.end && segment.end > span.start,
        )
        .map((segment) => ({
            ...scheduleLine({
                ...segment,
                start: Math.max(segment.start, span.start),
                end: Math.min(segment.end, span.end),
            }),
        }));

    return {
        code: operation.code,
        lines: [
            { text: `Интервал ${operation.content.time}`, hideInCompact: true },
            ...lines,
        ],
    };
}
