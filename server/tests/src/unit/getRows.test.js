import {
    afterAll,
    afterEach,
    beforeEach,
    expect,
    jest,
    test,
} from "@jest/globals";

const launch = jest.fn();
const originalExecutablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
const website = {
    WEBSITE_URL: "https://schedule.example",
    SELECTOR_FOR_WAIT: ".schedule",
    SELECTOR_TO_WORK: ".schedule tr",
    BUTTON_FOR_TOMORROW_SCHEDULE: ".schedule-tab",
};

jest.unstable_mockModule("puppeteer", () => ({ default: { launch } }));
jest.unstable_mockModule("../../../service/index.js", () => ({
    getQueue: () => ({ getQueues: () => [{ code: "1.1" }] }),
}));
jest.unstable_mockModule("../../../constants/index.js", () => ({
    ScrapperWebsiteConstants: website,
}));

const { getRows } = await import("../../../utils/getRows.js");

const todayRaw = [
    {
        time: "10:00-10:30",
        values: [{ content: "1.1", className: "off" }],
    },
];
const tomorrowRaw = [
    {
        time: "11:00-11:30",
        values: [{ content: "1.1", className: "probably" }],
    },
];

let page;
let browser;
let tomorrowButton;

function enableTomorrow() {
    page.$$.mockResolvedValue([{}, tomorrowButton]);
    page.$$eval
        .mockResolvedValueOnce(todayRaw)
        .mockResolvedValueOnce(tomorrowRaw);
}

beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers({ now: new Date("2026-12-01T08:15:00.000Z") });
    delete process.env.PUPPETEER_EXECUTABLE_PATH;

    page = {
        goto: jest.fn().mockResolvedValue(undefined),
        waitForSelector: jest.fn().mockResolvedValue({}),
        $$eval: jest.fn().mockResolvedValue(todayRaw),
        $$: jest.fn().mockResolvedValue([]),
        close: jest.fn().mockResolvedValue(undefined),
    };
    tomorrowButton = { click: jest.fn().mockResolvedValue(undefined) };
    browser = {
        newPage: jest.fn().mockResolvedValue(page),
        close: jest.fn().mockResolvedValue(undefined),
    };
    launch.mockResolvedValue(browser);
});

afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
});

afterAll(() => {
    if (originalExecutablePath === undefined) {
        delete process.env.PUPPETEER_EXECUTABLE_PATH;
    } else {
        process.env.PUPPETEER_EXECUTABLE_PATH = originalExecutablePath;
    }
});

test("returns today's rows without exposing the browser and closes it once", async () => {
    await expect(getRows()).resolves.toEqual({
        rows: [{ ...todayRaw[0], isCurrent: true }],
        tomorrowRows: null,
    });

    expect(browser.close).toHaveBeenCalledTimes(1);
    expect(page.goto).toHaveBeenCalledWith(
        website.WEBSITE_URL,
        expect.any(Object),
    );
    expect(tomorrowButton.click).not.toHaveBeenCalled();
});

test("returns tomorrow's rows and closes the browser once", async () => {
    enableTomorrow();

    await expect(getRows()).resolves.toEqual({
        rows: [{ ...todayRaw[0], isCurrent: true }],
        tomorrowRows: [{ ...tomorrowRaw[0], isCurrent: false }],
    });

    expect(tomorrowButton.click).toHaveBeenCalledTimes(1);
    expect(browser.close).toHaveBeenCalledTimes(1);
});

test("waits for browser cleanup before resolving", async () => {
    let finishClose;
    let notifyCloseStarted;
    const closeStarted = new Promise((resolve) => {
        notifyCloseStarted = resolve;
    });

    browser.close.mockImplementation(() => {
        notifyCloseStarted();

        return new Promise((resolve) => {
            finishClose = resolve;
        });
    });

    const result = getRows();
    let settled = false;

    result.then(() => {
        settled = true;
    });

    await closeStarted;
    expect(settled).toBe(false);
    finishClose();
    await expect(result).resolves.toHaveProperty("rows");
    expect(browser.close).toHaveBeenCalledTimes(1);
});

test.each([
    ["page creation", (error) => browser.newPage.mockRejectedValue(error)],
    ["navigation", (error) => page.goto.mockRejectedValue(error)],
    [
        "today's selector",
        (error) => page.waitForSelector.mockRejectedValue(error),
    ],
    ["today's extraction", (error) => page.$$eval.mockRejectedValue(error)],
    ["tab discovery", (error) => page.$$.mockRejectedValue(error)],
    [
        "tomorrow's tab click",
        (error) => {
            enableTomorrow();
            tomorrowButton.click.mockRejectedValue(error);
        },
    ],
    [
        "tomorrow's selector",
        (error) => {
            enableTomorrow();
            page.waitForSelector
                .mockResolvedValueOnce({})
                .mockRejectedValueOnce(error);
        },
    ],
    [
        "tomorrow's extraction",
        (error) => {
            page.$$.mockResolvedValue([{}, tomorrowButton]);
            page.$$eval
                .mockResolvedValueOnce(todayRaw)
                .mockRejectedValueOnce(error);
        },
    ],
])(
    "closes the browser and preserves the error from %s",
    async (stage, fail) => {
        const error = new Error(`${stage} failed`);

        fail(error);

        await expect(getRows()).rejects.toBe(error);
        expect(browser.close).toHaveBeenCalledTimes(1);
    },
);

test.each(["invalid", "25:00-26:00"])(
    "closes the browser when mapping an invalid interval throws: %s",
    async (time) => {
        page.$$eval.mockResolvedValue([{ time, values: [] }]);

        await expect(getRows()).rejects.toBeInstanceOf(TypeError);
        expect(browser.close).toHaveBeenCalledTimes(1);
    },
);

test("preserves a launch error without attempting browser cleanup", async () => {
    const error = new Error("launch failed");

    launch.mockRejectedValue(error);

    await expect(getRows()).rejects.toBe(error);
    expect(browser.newPage).not.toHaveBeenCalled();
    expect(browser.close).not.toHaveBeenCalled();
});

test("rejects when browser cleanup fails after a successful scrape", async () => {
    const error = new Error("close failed");

    browser.close.mockRejectedValue(error);

    await expect(getRows()).rejects.toBe(error);
    expect(browser.close).toHaveBeenCalledTimes(1);
});

test("preserves the scrape error and logs a simultaneous cleanup error", async () => {
    const scrapeError = new Error("navigation failed");
    const closeError = new Error("close failed");
    const logError = jest.spyOn(console, "error").mockImplementation(() => {});

    page.goto.mockRejectedValue(scrapeError);
    browser.close.mockRejectedValue(closeError);

    await expect(getRows()).rejects.toBe(scrapeError);
    expect(browser.close).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(expect.any(String), closeError);
});

test("keeps the configured Chromium executable path", async () => {
    process.env.PUPPETEER_EXECUTABLE_PATH = "/usr/bin/chromium";

    await getRows();

    expect(launch).toHaveBeenCalledWith(
        expect.objectContaining({
            executablePath: "/usr/bin/chromium",
        }),
    );
    expect(browser.close).toHaveBeenCalledTimes(1);
});
