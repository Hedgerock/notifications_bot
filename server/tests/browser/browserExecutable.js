import { existsSync } from "node:fs";

/** Browser resolution for the optional page checks; never downloads software. */
export function resolveBrowserExecutable(
    puppeteer,
    {
        executablePath = process.env.PUPPETEER_EXECUTABLE_PATH,
        exists = existsSync,
    } = {},
) {
    if (executablePath) {
        if (!exists(executablePath)) {
            throw new Error(
                `Браузер из PUPPETEER_EXECUTABLE_PATH не найден: ${executablePath}`,
            );
        }

        return executablePath;
    }

    let lookupError;

    for (const channel of [undefined, "chrome"]) {
        try {
            const candidate = channel
                ? puppeteer.executablePath(channel)
                : puppeteer.executablePath();

            if (exists(candidate)) {
                return candidate;
            }
        } catch (error) {
            lookupError = error;
        }
    }

    throw new Error(
        "Для test:page не найден браузер Puppeteer или установленный Chrome. " +
            "Укажите путь к Chrome/Chromium в PUPPETEER_EXECUTABLE_PATH " +
            "или установите браузер командой pnpm exec puppeteer browsers install chrome.",
        { cause: lookupError },
    );
}
