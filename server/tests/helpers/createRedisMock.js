import { jest } from "@jest/globals";

export function createRedisMock() {
    const entries = new Map();
    let evaluation = Promise.resolve();
    const redis = {
        get: jest.fn(async (key) => {
            const entry = entries.get(key);

            if (
                entry &&
                entry.expiresAt !== null &&
                entry.expiresAt <= Date.now()
            ) {
                entries.delete(key);

                return null;
            }

            return entry?.value ?? null;
        }),
        set: jest.fn(async (key, value, options = {}) => {
            const entry = entries.get(key);
            const exists =
                entry &&
                (entry.expiresAt === null || entry.expiresAt > Date.now());

            if ((options.NX && exists) || (options.XX && !exists)) {
                return null;
            }

            entries.set(key, {
                value,
                expiresAt:
                    options.EX === undefined
                        ? null
                        : Date.now() + options.EX * 1000,
            });

            return "OK";
        }),
        del: jest.fn(async (key) => Number(entries.delete(key))),
        scanIterator: jest.fn(async function* ({ MATCH = "*" } = {}) {
            const pattern = new RegExp(
                "^" +
                    MATCH.split("*")
                        .map((part) =>
                            part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
                        )
                        .join(".*") +
                    "$",
            );

            yield [...entries]
                .filter(
                    ([key, entry]) =>
                        pattern.test(key) &&
                        (entry.expiresAt === null ||
                            entry.expiresAt > Date.now()),
                )
                .map(([key]) => key);
        }),
        eval: jest.fn((script, { keys, arguments: args }) => {
            const next = evaluation.then(async () => {
                if (script.includes("notification-change-reservation-v3")) {
                    const request = JSON.parse(args[0]),
                        raw = await redis.get(keys[1]);
                    const history =
                        raw === null
                            ? { schemaVersion: 1, attempts: [] }
                            : JSON.parse(raw);

                    if (
                        history.schemaVersion !== 1 ||
                        !Array.isArray(history.attempts)
                    ) {
                        throw new Error("Invalid change reservations");
                    }

                    const project = (changes, cutoff) =>
                        JSON.stringify(
                            changes
                                .filter((change) => change.end > cutoff)
                                .map((change) => [
                                    Math.max(change.start, cutoff),
                                    change.end,
                                    change.before,
                                    change.after,
                                ]),
                        );
                    const source = async (key, id) => {
                        const raw = await redis.get(key);

                        if (raw === null) {
                            throw new Error(
                                "Missing notification delivery source",
                            );
                        }

                        const state = JSON.parse(raw);

                        if (
                            state.schemaVersion !== 1 ||
                            state.eventId !== id ||
                            ![
                                "sending",
                                "sent",
                                "unknown",
                                "rejected",
                            ].includes(state.status)
                        ) {
                            throw new Error(
                                "Invalid notification delivery state",
                            );
                        }
                    };

                    if (request.mode === "remember") {
                        await source(keys[0], request.eventId);
                        const prior = history.attempts.find(
                            (attempt) => attempt.id === request.eventId,
                        );

                        if (prior) {
                            if (
                                prior.stateKey !== keys[0] ||
                                project(prior.changes, -1) !==
                                    project(request.changes, -1)
                            ) {
                                throw new Error(
                                    "Conflicting change reservation",
                                );
                            }

                            return 1;
                        }
                    } else if (request.mode === "reserve") {
                        if ((await redis.get(keys[0])) !== null) {
                            return 0;
                        }

                        for (const key of keys.slice(2)) {
                            if ((await redis.get(key)) !== null) {
                                return 0;
                            }
                        }

                        const candidate = project(
                            request.changes,
                            request.cutoff,
                        );

                        if (candidate === "[]") {
                            return 0;
                        }

                        for (const attempt of history.attempts) {
                            if (
                                project(attempt.changes, request.cutoff) ===
                                candidate
                            ) {
                                await source(attempt.stateKey, attempt.id);

                                return 0;
                            }
                        }
                    } else {
                        throw new Error("Invalid change reservation mode");
                    }

                    history.attempts.push({
                        id: request.eventId,
                        stateKey: keys[0],
                        changes: request.changes,
                    });

                    if (request.mode === "reserve") {
                        await redis.set(keys[0], request.record);
                    }

                    await redis.set(keys[1], JSON.stringify(history));

                    return 1;
                }

                if (!script.includes("notification-baseline-v2")) {
                    throw new Error("Unexpected Lua script");
                }

                const request = JSON.parse(args[0]),
                    raw = await redis.get(keys[0]);

                if (
                    raw === null &&
                    !request.operations.length &&
                    !request.knownDelivered
                ) {
                    return 0;
                }

                const state =
                    raw === null
                        ? { schemaVersion: 2, queues: {} }
                        : JSON.parse(raw);

                if (state.schemaVersion !== 2) {
                    throw new TypeError("Invalid schedule baseline");
                }

                for (const [code, graph] of Object.entries(
                    request.context.graphs,
                )) {
                    state.queues[code] ??= {
                        graph,
                        version: "seed-" + request.context.graphHashes[code],
                        observedAt: request.context.observedAt,
                        announced: {},
                    };
                }

                for (const operation of request.operations) {
                    const current = state.queues[operation.code];

                    if (
                        current.version === operation.beforeVersion ||
                        current.version.startsWith("seed-") ||
                        request.context.observedAt > current.observedAt
                    ) {
                        current.graph = operation.graph;
                        current.version = operation.id;
                        current.observedAt = request.context.observedAt;
                    }

                    current.announced ??= {};

                    for (const id of operation.announcedIds) {
                        current.announced[id] = true;
                    }
                }

                await redis.set(keys[0], JSON.stringify(state));

                return 1;
            });

            evaluation = next.catch(() => {});

            return next;
        }),
        multi: jest.fn(),
    };

    redis.mGet = jest.fn((keys) =>
        Promise.all(keys.map((key) => redis.get(key))),
    );

    redis.multi.mockImplementation(() => {
        const commands = [];
        const transaction = {
            set(...args) {
                commands.push(() => redis.set(...args));

                return transaction;
            },
            del(...args) {
                commands.push(() => redis.del(...args));

                return transaction;
            },
            async exec() {
                const results = [];

                for (const command of commands) {
                    results.push(await command());
                }

                return results;
            },
        };

        return transaction;
    });

    return redis;
}
