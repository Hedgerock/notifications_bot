import { notificationService } from "../../service/index.js";
import {
    notificationHash,
    notificationOperations,
} from "../../utils/notificationUpdates.js";

export async function startTodoNotification(
    options,
    schedules,
    assertCurrent = () => {},
) {
    for (const schedule of schedules) {
        assertCurrent();
        let probe = notificationOperations(
            notificationService,
            options,
            schedule,
            null,
        );
        let baseline = await notificationService.getScheduleBaseline(
            probe.context,
        );

        if (baseline && options.queues.some((q) => !baseline.queues[q.code])) {
            await notificationService.commitScheduleBaseline(probe.context);
            baseline = await notificationService.getScheduleBaseline(
                probe.context,
            );
        }

        const { context, operations } = notificationOperations(
            notificationService,
            options,
            schedule,
            baseline,
        );
        const pending = [];

        for (const operation of operations) {
            const previous =
                await notificationService.getDeliveryState(operation);

            if (previous) {
                if (previous.status === "sent" && !baseline) {
                    await notificationService.commitScheduleBaseline(
                        context,
                        [],
                        true,
                    );
                }

                continue;
            }

            if (
                operation.kind === "initial" &&
                (await notificationService.isLegacyEventSent(operation))
            ) {
                await notificationService.beginDelivery(operation, true);
                await notificationService.commitScheduleBaseline(
                    context,
                    [],
                    true,
                );
                continue;
            }

            pending.push(operation);
        }

        for (const kind of ["initial", "change"]) {
            const selected = pending
                .filter((op) => op.kind === kind)
                .sort((a, b) => a.code.localeCompare(b.code));

            for (let index = 0; index < selected.length; index += 3) {
                const group = selected.slice(index, index + 3);

                assertCurrent();
                const current = notificationOperations(
                    notificationService,
                    options,
                    schedule,
                    baseline,
                ).operations;

                if (
                    !group.every((op) =>
                        current.some((candidate) => candidate.id === op.id),
                    )
                ) {
                    continue;
                }

                const jobId = `schedule-v2-${notificationHash(group.map((op) => op.id))}`;

                await notificationService.addNewJob(
                    {
                        notificationsAbout: "activeQueues",
                        currentFields: {
                            notification_for: options.notificationFor,
                            user_id: options.userId,
                            group_id: options.groupId,
                            time_before_notify: options.timeBeforeNotify,
                            schedule_date: schedule.scheduleDate,
                            selected_codes: options.queues.map((q) => q.code),
                            operations: group,
                            queues_data: group.map((op) => ({
                                code: op.code,
                                content: op.content ?? { time: "", value: [] },
                            })),
                        },
                    },
                    {
                        delay: 0,
                        jobId,
                        attempts: 1,
                        removeOnComplete: true,
                        removeOnFail: false,
                    },
                );
            }
        }
    }
}
