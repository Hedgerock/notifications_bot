import {jest} from "@jest/globals";

export function createRedisMock() {
    const entries = new Map();
    const redis = {
        get: jest.fn(async key => {
            const entry = entries.get(key);
            if (entry && entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
                entries.delete(key);
                return null;
            }
            return entry?.value ?? null;
        }),
        set: jest.fn(async (key, value, options = {}) => {
            entries.set(key, {
                value,
                expiresAt: options.EX === undefined ? null : Date.now() + options.EX * 1000
            });
            return "OK";
        }),
        del: jest.fn(async key => Number(entries.delete(key))),
        multi: jest.fn()
    };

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
                for (const command of commands) results.push(await command());
                return results;
            }
        };
        return transaction;
    });

    return redis;
}
