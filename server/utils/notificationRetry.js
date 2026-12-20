const preparationAttempts = 3;
const preparationBackoffMs = 5_000;
const guardField = "notificationRetryGuard";
const transientCodes = new Set([
    "ECONNABORTED",
    "ECONNREFUSED",
    "ECONNRESET",
    "EPIPE",
    "ETIMEDOUT",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "EAI_AGAIN",
    "ENOTFOUND",
    "08000",
    "08001",
    "08003",
    "08006",
    "40001",
    "40P01",
    "53300",
    "57P01",
    "57P02",
    "57P03",
    "SCHEDULE_VIEW_CHANGED",
]);
const transientNames = new Set([
    "TimeoutError",
    "ConnectionTimeoutError",
    "SocketTimeoutError",
    "SocketClosedUnexpectedlyError",
    "ClientOfflineError",
    "SocketTimeoutDuringMaintenanceError",
    "CommandTimeoutDuringMaintenanceError",
    "SequelizeConnectionAcquireTimeoutError",
]);

export function notificationJobOptions(jobId) {
    return {
        delay: 0,
        jobId,
        attempts: preparationAttempts,
        backoff: { type: "exponential", delay: preparationBackoffMs },
        removeOnComplete: true,
        removeOnFail: false,
    };
}

export function isTransientPreparationError(error) {
    if (error?.code === "ETELEGRAM") {
        return false;
    }

    const pending = [error];
    const visited = new Set();

    while (pending.length) {
        const current = pending.pop();

        if (!current || typeof current !== "object" || visited.has(current)) {
            continue;
        }

        visited.add(current);

        if (
            transientCodes.has(current.code) ||
            transientNames.has(current.name) ||
            transientNames.has(current.constructor?.name)
        ) {
            return true;
        }

        pending.push(current.cause, current.original, current.parent);
    }

    return false;
}

function supportsPreparationRetry(job) {
    return (
        job.opts?.attempts === preparationAttempts &&
        job.data?.notificationsAbout === "activeQueues" &&
        Array.isArray(job.data.currentFields?.operations)
    );
}

function canRetryPreparation(job, error) {
    return (
        supportsPreparationRetry(job) &&
        !Object.hasOwn(job.data, guardField) &&
        isTransientPreparationError(error)
    );
}

/** The marker is written before the final settings check and any reservation. */
export async function runNotificationJob(job, execute) {
    const beforeReservation = async () => {
        if (
            !supportsPreparationRetry(job) ||
            Object.hasOwn(job.data, guardField)
        ) {
            return;
        }

        // Close in memory before awaiting Redis: a lost marker acknowledgement
        // must not reopen automatic retries in this processor invocation.
        job.data = {
            ...job.data,
            [guardField]: {
                schemaVersion: 1,
                phase: "reservation_started",
            },
        };
        await job.update(job.data);
    };

    try {
        if (Object.hasOwn(job.data ?? {}, guardField)) {
            throw Object.assign(
                new Error("Notification reservation phase already started"),
                { code: "NOTIFICATION_RETRY_BOUNDARY" },
            );
        }

        return await execute({ beforeReservation });
    } catch (error) {
        if ((job.opts?.attempts ?? 1) > 1 && !canRetryPreparation(job, error)) {
            job.discard();
        }

        throw error;
    }
}

/** Called by Bull after attemptsMade has been incremented for this failure. */
export function notificationFailureSummary(job, error) {
    const attemptsMade = job.attemptsMade ?? 0;
    const maxAttempts = job.opts?.attempts ?? 1;

    return {
        attemptsMade,
        maxAttempts,
        retryPlanned:
            attemptsMade < maxAttempts &&
            !job.isDiscarded?.() &&
            canRetryPreparation(job, error),
    };
}
