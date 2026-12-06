import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

import { createBackgroundTask } from "../../../utils/createBackgroundTask.js";

beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((done, fail) => {
        resolve = done;
        reject = fail;
    });

    return { promise, resolve, reject };
}

test("creating a background task does not start it", () => {
    const handler = jest.fn();

    createBackgroundTask("test", handler);
    expect(handler).not.toHaveBeenCalled();
});

test("overlapping ticks share one operation and do not schedule a catch-up pass", async () => {
    const held = deferred();
    const handler = jest
        .fn()
        .mockReturnValueOnce(held.promise)
        .mockResolvedValue("next result");
    const run = createBackgroundTask("test", handler);
    const first = run("first");
    const second = run("second");
    const third = run("third");

    expect(second).toBe(first);
    expect(third).toBe(first);
    await Promise.resolve();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith("first");
    held.resolve();
    await Promise.all([first, second, third]);
    expect(handler).toHaveBeenCalledTimes(1);
    await run("next");
    expect(handler).toHaveBeenCalledTimes(2);
    expect(handler).toHaveBeenLastCalledWith("next");
});

test.each(["sync", "async"])(
    "a %s failure is handled and does not block the next run",
    async (kind) => {
        const error = new Error("dependency unavailable");
        const handler = jest
            .fn()
            .mockImplementationOnce(() => {
                if (kind === "sync") {
                    throw error;
                }

                return Promise.reject(error);
            })
            .mockResolvedValue(undefined);
        const run = createBackgroundTask("scheduler", handler);

        await expect(run()).resolves.toBeUndefined();
        expect(console.error).toHaveBeenCalledWith(
            "Фоновая задача scheduler завершилась с ошибкой",
            error,
        );
        await expect(run()).resolves.toBeUndefined();
        expect(handler).toHaveBeenCalledTimes(2);
        expect(console.error).toHaveBeenCalledTimes(1);
    },
);

test("overlapping callers receive one handled failure and release the operation", async () => {
    const held = deferred();
    const handler = jest
        .fn()
        .mockReturnValueOnce(held.promise)
        .mockResolvedValue(undefined);
    const run = createBackgroundTask("scheduler", handler);
    const first = run();
    const second = run();

    held.reject(new Error("failure"));
    await expect(Promise.all([first, second])).resolves.toEqual([
        undefined,
        undefined,
    ]);
    expect(console.error).toHaveBeenCalledTimes(1);
    await run();
    expect(handler).toHaveBeenCalledTimes(2);
});

test("an unfinished or failing task does not block a different task", async () => {
    const held = deferred();
    const slow = createBackgroundTask("slow", () => held.promise);
    const independent = jest.fn().mockResolvedValue(undefined);
    const runOther = createBackgroundTask("other", independent);
    const first = slow();

    await runOther();
    await runOther();
    expect(independent).toHaveBeenCalledTimes(2);
    held.reject(new Error("slow failure"));
    await first;
    await runOther();
    expect(independent).toHaveBeenCalledTimes(3);
});
