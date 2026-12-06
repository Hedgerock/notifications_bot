import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

const clients = [];
const invalidate = jest.fn();
let checkUpdates;

jest.unstable_mockModule("../../../constants/index.js", () => ({ clients }));
jest.unstable_mockModule("../../../service/index.js", () => ({
    getHtmlService: () => ({ invalidateHtmlContent: invalidate }),
}));

beforeEach(async () => {
    jest.resetModules();
    clients.length = 0;
    invalidate.mockReset().mockResolvedValue({
        status: true,
        html: "<table></table>",
        heading: "Today",
        dateKey: "2026-12-03",
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    ({ checkUpdates } = await import("../../../utils/checkUpdates.js"));
});
afterEach(() => jest.restoreAllMocks());

function decode(frame) {
    expect(frame.endsWith("\n\n")).toBe(true);
    expect(frame.startsWith("data: ")).toBe(true);

    return JSON.parse(frame.slice(6).trim());
}

test("sends a complete SSE frame with matching table, heading and date", async () => {
    const client = { write: jest.fn() };

    clients.push(client);

    await checkUpdates();

    expect(decode(client.write.mock.calls[0][0])).toEqual({
        available: true,
        html: "<table></table>",
        heading: "Today",
        dateKey: "2026-12-03",
    });
});

test("does not resend an unchanged successful rendering", async () => {
    const client = { write: jest.fn() };

    clients.push(client);
    invalidate.mockResolvedValue({ status: false, html: "same" });

    await checkUpdates();

    expect(client.write).not.toHaveBeenCalled();
});

test("marks data unavailable on failure and restores it after recovery even if rendering is unchanged", async () => {
    const client = { write: jest.fn() };

    clients.push(client);
    invalidate.mockRejectedValueOnce(new Error("source unavailable"));

    await expect(checkUpdates()).resolves.toBeUndefined();
    expect(decode(client.write.mock.calls[0][0])).toMatchObject({
        available: false,
    });
    invalidate.mockResolvedValue({
        status: false,
        html: "same",
        heading: "Today",
        dateKey: "2026-12-03",
    });
    await checkUpdates();
    expect(decode(client.write.mock.calls[1][0])).toMatchObject({
        available: true,
        html: "same",
    });
});

test("overlapping polls share one update and broadcast once", async () => {
    let finish;

    invalidate.mockImplementation(
        () =>
            new Promise((resolve) => {
                finish = resolve;
            }),
    );
    const client = { write: jest.fn() };

    clients.push(client);
    const first = checkUpdates();
    const second = checkUpdates();

    finish({
        status: true,
        html: "same",
        heading: "Today",
        dateKey: "2026-12-03",
    });

    await Promise.all([first, second]);

    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(client.write).toHaveBeenCalledTimes(1);
});

test("a failed or closed client does not prevent delivery to other clients", async () => {
    const closed = { writableEnded: true, write: jest.fn() };
    const failed = {
        write: jest.fn(() => {
            throw new Error("closed socket");
        }),
    };
    const healthy = { write: jest.fn() };

    clients.push(closed, failed, healthy);

    await checkUpdates();

    expect(closed.write).not.toHaveBeenCalled();
    expect(healthy.write).toHaveBeenCalledTimes(1);
});
