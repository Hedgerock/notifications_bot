import { LightStatus } from "../constants/index.js";

export function remainingChangeSignature(changes, cutoff) {
    return JSON.stringify(
        changes
            .filter((change) => change.end > cutoff)
            .map((change) => ({
                start: Math.max(change.start, cutoff),
                end: change.end,
                before: change.before,
                after: change.after,
            })),
    );
}

export function readChangeReservations(raw) {
    if (raw === null) {
        return { schemaVersion: 1, attempts: [] };
    }

    const history = JSON.parse(raw);

    if (history?.schemaVersion !== 1 || !Array.isArray(history.attempts)) {
        throw new TypeError("Invalid change reservations");
    }

    for (const attempt of history.attempts) {
        if (
            !/^change-v2-[a-f0-9]{64}$/.test(attempt?.id) ||
            attempt.stateKey !==
                `notification:delivery:v2:${attempt.id.slice(10)}` ||
            !Array.isArray(attempt.changes) ||
            !attempt.changes.length
        ) {
            throw new TypeError("Invalid change reservation");
        }

        let previous = -1;

        for (const change of attempt.changes) {
            const status = (value) =>
                value === null || Object.hasOwn(LightStatus, value);

            if (
                !change ||
                !Number.isInteger(change.start) ||
                !Number.isInteger(change.end) ||
                change.start < 0 ||
                change.end > 1440 ||
                change.start < previous ||
                change.end <= change.start ||
                !status(change.before) ||
                !status(change.after) ||
                change.before === change.after
            ) {
                throw new TypeError("Invalid reserved change");
            }

            previous = change.end;
        }
    }

    return history;
}

export { changeReservationScript } from "./notificationScripts.js";
