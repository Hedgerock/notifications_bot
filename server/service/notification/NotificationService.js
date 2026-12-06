import { isInNotificationWindow } from "../../utils/notificationTime.js";
import { RedisParent } from "../parent/RedisParent.js";
import {
    UTILITY_DELIMITER_FOR_DATA,
    UTILITY_EMPTY_VALUE,
} from "../../dictionary/index.js";
import {
    emojis,
    LightStatus,
    NotificationConstants,
} from "../../constants/index.js";
import { normalizeTelegramId } from "../../utils/notificationEvent.js";
import { parseScheduleInterval } from "../../utils/scheduleTime.js";
import { AppCoreConstants } from "../../constants/AppCoreConstantsClass.js";
import { remainingMinute } from "../../utils/scheduleComparison.js";
import {
    changeReservationScript,
    readChangeReservations,
    remainingChangeSignature,
} from "../../utils/notificationReservations.js";
import { notificationTargetRepository } from "./repository/NotificationTargetRepository.js";
import { commitScheduleBaselineScript } from "../../utils/notificationScripts.js";

const legacyCompatibilityUntil =
    Date.now() +
    NotificationConstants.MAX_VALUE_OF_TIME_NOTIFICATION_IN_MINUTES * 60_000;

class NotificationService extends RedisParent {
    async getCurrentRecipient(fields) {
        const type = fields.notification_for;

        if (!["user", "group"].includes(type)) {
            throw new TypeError("Invalid notification target");
        }

        const id = normalizeTelegramId(
            type === "group" ? fields.group_id : fields.user_id,
        );
        const target = await (type === "group"
            ? notificationTargetRepository.getGroup(id)
            : notificationTargetRepository.getUser(id));

        if (
            !target ||
            target.is_subscriber !== true ||
            target.is_muted === true
        ) {
            return null;
        }

        const userId =
            type === "group" ? normalizeTelegramId(target.user_id) : id;

        if (type === "group") {
            const linked =
                await notificationTargetRepository.getLinkedSubscription(
                    userId,
                );

            if (linked?.is_subscriber !== true) {
                return null;
            }
        }

        const queues = type === "group" ? target.groupQueues : target.queues;
        const lead = target.time?.time_value_minutes;

        if (
            !Array.isArray(queues) ||
            !Number.isFinite(lead) ||
            lead <= 0 ||
            queues.some(
                (queue) =>
                    typeof queue.code !== "string" ||
                    !/^\d+\.\d+$/.test(queue.code),
            )
        ) {
            throw new TypeError("Invalid current notification settings");
        }

        return {
            notificationFor: type,
            userId,
            ...(type === "group" ? { groupId: id } : {}),
            queues: [...new Set(queues.map((queue) => queue.code))]
                .sort()
                .map((code) => ({ code })),
            timeBeforeNotify: lead,
        };
    }

    /**
     * @template T
     * @param {NotificationFields<T>} data
     * @param {import("bull").JobOptions} [opts]
     * @returns {Promise<import("bull").Job<NotificationFields<T>>>}
     */
    async addNewJob(data, opts) {
        return AppCoreConstants.NOTIFICATIONS.add(data, opts);
    }

    async getScheduleBaseline(context) {
        const raw = await this._getRedisValue(context.stateKey);

        if (raw === null) {
            return null;
        }

        const baseline = JSON.parse(raw);

        if (
            baseline?.schemaVersion !== 2 ||
            !baseline.queues ||
            Array.isArray(baseline.queues)
        ) {
            throw new TypeError("Invalid schedule baseline");
        }

        for (const entry of Object.values(baseline.queues)) {
            if (
                !Array.isArray(entry.graph) &&
                entry.graph &&
                Object.keys(entry.graph).length === 0
            ) {
                entry.graph = [];
            }

            if (
                !Array.isArray(entry.graph) ||
                typeof entry.version !== "string" ||
                !entry.version ||
                !Number.isFinite(entry.observedAt)
            ) {
                throw new TypeError("Invalid queue baseline");
            }

            let previousEnd = -1;

            for (const segment of entry.graph) {
                if (
                    !Number.isInteger(segment.start) ||
                    !Number.isInteger(segment.end) ||
                    segment.start < 0 ||
                    segment.end <= segment.start ||
                    segment.start < previousEnd ||
                    !Object.hasOwn(LightStatus, segment.status)
                ) {
                    throw new TypeError("Invalid baseline interval");
                }

                previousEnd = segment.end;
            }
        }

        return baseline;
    }

    /** Atomically merges confirmed queues; a late older acknowledgement cannot overwrite a newer graph. */
    async commitScheduleBaseline(
        context,
        operations = [],
        knownDelivered = false,
    ) {
        return AppCoreConstants.REDIS.eval(commitScheduleBaselineScript, {
            keys: [context.stateKey],
            arguments: [
                JSON.stringify({ context, operations, knownDelivered }),
            ],
        });
    }

    async getDeliveryState(event) {
        const raw = await this._getRedisValue(event.stateKey);
        const read = async (value, identity, skipped = 0) => {
            const state = this.#readDelivery(value, identity);

            if (event.reservation) {
                await this.#reserveChange(
                    event,
                    identity,
                    "remember",
                    undefined,
                    skipped,
                );
            }

            return state;
        };

        if (raw !== null) {
            return read(raw, event);
        }

        // Preserve reservations written when change IDs still depended on the clock.
        const previous = event.previousIdentities ?? [];

        if (previous.length) {
            const records = await AppCoreConstants.REDIS.mGet(
                previous.map((identity) => identity.stateKey),
            );

            for (let index = 0; index < records.length; index++) {
                if (records[index] !== null) {
                    return read(records[index], previous[index], index + 1);
                }
            }
        }

        if (event.reservation) {
            const cutoff = Math.min(
                1440,
                remainingMinute(event.reservation.scheduleDate),
            );
            const signature = remainingChangeSignature(
                event.reservation.changes,
                cutoff,
            );

            if (signature === "[]") {
                return null;
            }

            const history = readChangeReservations(
                await this._getRedisValue(event.reservation.stateKey),
            );

            for (const attempt of history.attempts) {
                if (
                    remainingChangeSignature(attempt.changes, cutoff) !==
                    signature
                ) {
                    continue;
                }

                const original = await this._getRedisValue(attempt.stateKey);

                if (original === null) {
                    throw new TypeError("Missing notification delivery source");
                }

                return this.#readDelivery(original, attempt);
            }
        }

        return null;
    }

    #readDelivery(raw, identity) {
        const state = JSON.parse(raw);

        if (
            state?.schemaVersion !== 1 ||
            state.eventId !== identity.id ||
            !["sending", "sent", "unknown", "rejected"].includes(state.status)
        ) {
            throw new TypeError("Invalid notification delivery state");
        }

        return state;
    }

    async #reserveChange(event, source, mode, state, skipped = 0) {
        const reservation = event.reservation;

        return AppCoreConstants.REDIS.eval(changeReservationScript, {
            keys: [
                source.stateKey,
                reservation.stateKey,
                ...(mode === "reserve"
                    ? (event.previousIdentities ?? []).map(
                          (identity) => identity.stateKey,
                      )
                    : []),
            ],
            arguments: [
                JSON.stringify({
                    mode,
                    eventId: source.id,
                    changes: reservation.changes.slice(skipped),
                    cutoff: Math.min(
                        1440,
                        remainingMinute(reservation.scheduleDate),
                    ),
                    record: state === undefined ? null : JSON.stringify(state),
                }),
            ],
        });
    }

    #deliveryRecord(event, status, details = {}) {
        return {
            schemaVersion: 1,
            eventId: event.id,
            status,
            updatedAt: new Date().toISOString(),
            ...details,
        };
    }

    async beginDelivery(event, legacySent = false) {
        const state = this.#deliveryRecord(
            event,
            legacySent ? "sent" : "sending",
            legacySent ? { source: "legacy" } : {},
        );

        if (event.reservation) {
            return (
                (await this.#reserveChange(event, event, "reserve", state)) ===
                1
            );
        }

        return (
            (await AppCoreConstants.REDIS.set(
                event.stateKey,
                JSON.stringify(state),
                {
                    NX: true,
                },
            )) === "OK"
        );
    }

    async finishDelivery(event, status, details = {}) {
        if (!["sent", "unknown", "rejected"].includes(status)) {
            throw new TypeError("Invalid delivery outcome");
        }

        const state = this.#deliveryRecord(event, status, details);
        const result = await AppCoreConstants.REDIS.set(
            event.stateKey,
            JSON.stringify(state),
            {
                XX: true,
            },
        );

        if (result !== "OK") {
            throw new Error("Delivery reservation disappeared");
        }
    }

    /** Compatibility with unexpired R3 marks, including combined queue selections. */
    async isLegacyEventSent(event) {
        if (Date.now() >= legacyCompatibilityUntil) {
            return false;
        }

        const pattern =
            event.recipientType === "group"
                ? `notified:*:${event.recipientId}:*`
                : `notified:${event.recipientId}:*`;

        for await (const batch of AppCoreConstants.REDIS.scanIterator({
            MATCH: pattern,
            COUNT: 100,
        })) {
            for (const key of Array.isArray(batch) ? batch : [batch]) {
                const match = /^notified:(-?\d+):(?:(-?\d+):)?(.+)$/.exec(key);

                if (!match) {
                    continue;
                }

                const [, userId, groupId, codes] = match;

                if (
                    event.recipientType === "user" &&
                    (groupId ||
                        normalizeTelegramId(userId) !== event.recipientId)
                ) {
                    continue;
                }

                if (
                    event.recipientType === "group" &&
                    (!groupId ||
                        normalizeTelegramId(groupId) !== event.recipientId)
                ) {
                    continue;
                }

                const containsEvent = codes
                    .split(UTILITY_EMPTY_VALUE)
                    .some((token) => {
                        const [code, ...ranges] = token.split(
                            UTILITY_DELIMITER_FOR_DATA,
                        );

                        return (
                            code === event.queueCode &&
                            ranges.some((range) => {
                                const interval = parseScheduleInterval(range);

                                return (
                                    interval.start === event.start &&
                                    interval.end === event.end
                                );
                            })
                        );
                    });

                if (!containsEvent) {
                    continue;
                }

                const raw = await this._getRedisValue(key);

                if (raw === null) {
                    continue;
                }

                const sentAt = Number(raw);

                if (!Number.isFinite(sentAt) || sentAt <= 0) {
                    throw new TypeError("Invalid legacy delivery timestamp");
                }

                if (
                    Math.abs(event.startsAt - sentAt) <=
                    NotificationConstants.MAX_VALUE_OF_TIME_NOTIFICATION_IN_MINUTES *
                        60_000
                ) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * @param {QueueInstance[]} activeQueues
     * @param {NotificationSchedule["events"]} events
     * @param {number} timeBeforeNotify
     * @returns {{finalQueues: {code: string, content: {time: string, value: string[]}}[], codes: string}}
     */
    getQueuesForWorkAndCodes(
        activeQueues,
        events,
        timeBeforeNotify,
        now = new Date(),
    ) {
        const finalQueues = [];

        for (const { code } of activeQueues) {
            let nearest;

            for (const event of events[code] || []) {
                if (
                    isInNotificationWindow(
                        event.startsAt,
                        now,
                        timeBeforeNotify,
                    ) &&
                    (!nearest || event.startsAt < nearest.startsAt)
                ) {
                    nearest = event;
                }
            }

            if (nearest) {
                finalQueues.push({ code, content: nearest.content });
            }
        }

        return { finalQueues, codes: this.#setUpCodes(finalQueues) };
    }

    /**
     *
     * @param {{code: string, content: {time: string, value: string[]}}[]} finalQueues
     * @returns {string}
     */
    #setUpCodes(finalQueues) {
        return finalQueues
            .map(
                (q) =>
                    `${q.code}${UTILITY_DELIMITER_FOR_DATA}${q.content.time.split(UTILITY_EMPTY_VALUE).join(UTILITY_DELIMITER_FOR_DATA)}`,
            )
            .join(UTILITY_EMPTY_VALUE);
    }

    /**
     *
     * @param {QueueInstance[]} activeQueues
     * @param {times: {[p:string]: {time: string, value: string[]}[]}} times
     * @returns {{finalQueues: {code: string, content: {time: string, value: string[]}}[], codes: string}}
     */
    getAllQueuesForWorkAndCodes(activeQueues, times) {
        /**
         *
         * @type {{code: string, content: {time: string, value: string[]}}[]}
         */
        const finalQueues = [];

        activeQueues.forEach((q) => {
            const code = q.code;
            const currentQueue = times[code];

            /**
             *
             * @type {{code: string, content: {time: string, value: string[]}}}
             */
            const middle = {
                code: code,
                content: {
                    time: "",
                    value: [],
                },
            };

            currentQueue.forEach((row) => {
                const time = row.time;
                const currentValue = row.value;

                if (!middle.content.time.length) {
                    middle.content.time = time;
                } else {
                    middle.content.time += ` ${time}`;
                }

                middle.content.value.push(
                    `${emojis.time} ${time}`,
                    ...currentValue,
                );
            });

            finalQueues.push(middle);
        });

        const codes = this.#setUpCodes(finalQueues);

        return { finalQueues, codes };
    }
}

export const notificationService = new NotificationService();
