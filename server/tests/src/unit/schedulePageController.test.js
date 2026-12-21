import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";

import { initFinalHtml } from "../../../utils/htmlUtils/initFinalHtml.js";

const getHtmlView = jest.fn();
const invalidateHtmlContent = jest.fn();
let controller;
let clients;

jest.unstable_mockModule("../../../service/index.js", () => ({
    getHtmlService: () => ({ getHtmlView, invalidateHtmlContent }),
}));
jest.unstable_mockModule("../../../workers/index.js", () => ({
    sessionCleanerWorker: jest.fn(),
}));
jest.unstable_mockModule(
    "../../../workers/appStatusNotificationWorker.js",
    () => ({
        appStatusNotificationWorker: jest.fn(),
    }),
);
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {},
}));
jest.unstable_mockModule("../../../utils/htmlUtils/index.js", () => ({
    initFinalHtml,
}));

beforeEach(async () => {
    jest.resetModules();
    invalidateHtmlContent.mockReset();
    getHtmlView.mockReset().mockResolvedValue({
        html: "<table></table>",
        heading: "Статус отключений на Ср 02.12.2026",
        dateKey: "2026-12-02",
        fetchedAt: "2026-12-02T08:15:00.000Z",
        dayInfo: {
            day: "Ср",
            modifiedDate: "02",
            modifiedMonth: "12",
            year: 2026,
        },
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    controller = await import("../../../controller/appController.js");
    ({ clients } = await import("../../../constants/index.js"));
});
afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
});

function connection() {
    const req = {
        on: jest.fn((event, handler) => {
            if (event === "close") {
                req.close = handler;
            }
        }),
    };
    const res = {
        setHeader: jest.fn(),
        flushHeaders: jest.fn(),
        write: jest.fn(),
    };

    return { req, res };
}

test("the HTTP page uses the heading captured with the table, not the later process date", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-02T22:00:01.000Z") });
    const res = { send: jest.fn() };

    await controller.mainRootFunction({}, res);

    expect(res.send.mock.calls[0][0]).toContain("Ср 02.12.2026");
    expect(res.send.mock.calls[0][0]).toContain('id="schedule-status"');
    expect(res.send.mock.calls[0][0]).toContain("Получен в 10:15");
});

test("a newly connected EventSource receives a complete current state immediately", async () => {
    const { req, res } = connection();

    await controller.eventsRootFunction(req, res);

    expect(clients).toContain(res);
    const frame = res.write.mock.calls[0][0];

    expect(frame.endsWith("\n\n")).toBe(true);
    expect(JSON.parse(frame.slice(6).trim())).toMatchObject({
        available: true,
        dateKey: "2026-12-02",
        fetchedAt: "2026-12-02T08:15:00.000Z",
    });
    req.close();
    expect(clients).not.toContain(res);
});

test("an HTTP collection failure keeps status 500 and renders a recoverable page shell", async () => {
    getHtmlView.mockRejectedValue(new Error("source unavailable"));
    const res = { status: jest.fn().mockReturnThis(), send: jest.fn() };

    await controller.mainRootFunction({}, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.send.mock.calls[0][0]).toContain('data-available="false"');
    expect(res.send.mock.calls[0][0]).toContain('src="/main.js"');
});

test("background SSE frames carry the fetch timestamp even with unchanged table data", async () => {
    const { req, res } = connection();

    await controller.eventsRootFunction(req, res);
    invalidateHtmlContent.mockResolvedValue({
        status: true,
        html: "same",
        heading: "Today",
        dateKey: "2026-12-02",
        fetchedAt: "2026-12-02T08:20:00.000Z",
    });
    const { checkUpdates } = await import("../../../utils/checkUpdates.js");

    await checkUpdates();
    expect(
        JSON.parse(res.write.mock.calls.at(-1)[0].slice(6).trim()),
    ).toMatchObject({ fetchedAt: "2026-12-02T08:20:00.000Z" });
    req.close();
});

test("a disconnected client is not written to after a slow initial read", async () => {
    let finish;

    getHtmlView.mockImplementation(
        () =>
            new Promise((resolve) => {
                finish = resolve;
            }),
    );
    const { req, res } = connection();
    const result = controller.eventsRootFunction(req, res);

    req.close();
    finish({ html: "late", heading: "late", dateKey: "2026-12-02" });

    await result;

    expect(res.write).not.toHaveBeenCalled();
    expect(clients).not.toContain(res);
});

test("an initial collection failure is sent as unavailable without a replacement table", async () => {
    getHtmlView.mockRejectedValue(new Error("source unavailable"));
    const { req, res } = connection();

    await controller.eventsRootFunction(req, res);

    expect(
        JSON.parse(res.write.mock.calls[0][0].slice(6).trim()),
    ).toMatchObject({
        available: false,
    });
});

test("a client that connected during a failure recovers even when the next table is unchanged", async () => {
    getHtmlView.mockRejectedValue(new Error("source unavailable"));
    const { req, res } = connection();

    await controller.eventsRootFunction(req, res);
    invalidateHtmlContent.mockResolvedValue({
        status: false,
        html: "fresh",
        heading: "Today",
        dateKey: "2026-12-02",
    });
    const { checkUpdates } = await import("../../../utils/checkUpdates.js");

    await checkUpdates();

    expect(
        JSON.parse(res.write.mock.calls[1][0].slice(6).trim()),
    ).toMatchObject({
        available: true,
        html: "fresh",
    });
});
