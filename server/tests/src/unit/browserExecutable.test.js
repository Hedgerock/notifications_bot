import { expect, jest, test } from "@jest/globals";

import { resolveBrowserExecutable } from "../../browser/browserExecutable.js";

const sdk = () => ({
    executablePath: jest.fn((channel) =>
        channel ? "system-chrome" : "bundled-chrome",
    ),
});

test("a configured executable takes precedence over automatic browser lookup", () => {
    const browser = sdk();
    const path = resolveBrowserExecutable(browser, {
        executablePath: "configured",
        exists: (value) => value === "configured",
    });

    expect(path).toBe("configured");
    expect(browser.executablePath).not.toHaveBeenCalled();
});

test("an invalid explicit executable is an error rather than a silent fallback", () => {
    const browser = sdk();

    expect(() =>
        resolveBrowserExecutable(browser, {
            executablePath: "missing",
            exists: () => false,
        }),
    ).toThrow(/PUPPETEER_EXECUTABLE_PATH.*missing/);
    expect(browser.executablePath).not.toHaveBeenCalled();
});

test("the installed Puppeteer browser remains the default when it exists", () => {
    const browser = sdk();

    expect(
        resolveBrowserExecutable(browser, {
            executablePath: "",
            exists: (value) => value === "bundled-chrome",
        }),
    ).toBe("bundled-chrome");
    expect(browser.executablePath).toHaveBeenCalledTimes(1);
});

test("a missing cached download falls back to the installed Chrome", () => {
    const browser = sdk();

    expect(
        resolveBrowserExecutable(browser, {
            executablePath: "",
            exists: (value) => value === "system-chrome",
        }),
    ).toBe("system-chrome");
    expect(browser.executablePath).toHaveBeenNthCalledWith(2, "chrome");
});

test("a Puppeteer lookup error still allows the standard Chrome lookup", () => {
    const browser = sdk();

    browser.executablePath.mockImplementationOnce(() => {
        throw new Error("Cache absent");
    });
    expect(
        resolveBrowserExecutable(browser, {
            executablePath: "",
            exists: (value) => value === "system-chrome",
        }),
    ).toBe("system-chrome");
});

test("an unavailable browser produces an actionable error with the lookup cause", () => {
    const cause = new Error("Chrome not installed");
    const browser = {
        executablePath: () => {
            throw cause;
        },
    };

    try {
        resolveBrowserExecutable(browser, {
            executablePath: "",
            exists: () => false,
        });

        throw new Error("Expected lookup failure");
    } catch (error) {
        expect(error.message).toContain("PUPPETEER_EXECUTABLE_PATH");
        expect(error.message).toContain(
            "pnpm exec puppeteer browsers install chrome",
        );
        expect(error.cause).toBe(cause);
    }
});
