import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

import { resolveBrowserExecutable } from "./browserExecutable.js";

const require = createRequire(import.meta.url);
const puppeteer = require("puppeteer");
const selectors = {
    STATUS_ENABLE: "on",
    STATUS_PROBABLY: "maybe",
    STATUS_POSSIBLE_OUTAGE: "possible",
    STATUS_OFF: "off",
    STATUS_SURE_OFF: "extra",
    WEBSITE_URL: "https://schedule.example",
};

Object.assign(process.env, selectors);
const { renderScheduleTable } =
    await import("../../utils/htmlUtils/scheduleTable.js");
const { initFinalHtml } =
    await import("../../utils/htmlUtils/initFinalHtml.js");
const queues = Array.from({ length: 12 }, (_, index) => ({
    code: `${Math.floor(index / 2) + 1}.${(index % 2) + 1}`,
}));
const time = (minutes) =>
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const statuses = ["on", "maybe", "possible", "off", "extra"];
const rows = Array.from({ length: 48 }, (_, slot) => ({
    time: `${time(slot * 30)}-${time((slot + 1) * 30)}`,
    values: queues.map((queue, index) => ({
        content: queue.code,
        className: `text-muted ${statuses[(slot + index) % statuses.length]}`,
    })),
}));
const day = { day: "Пн", modifiedDate: "21", modifiedMonth: "12", year: 2026 };
const payload = (
    fetchedAt = "2026-12-21T08:15:00.000Z",
    selectedRows = rows,
) => ({
    available: true,
    html: renderScheduleTable(
        selectedRows,
        queues,
        new Date("2026-12-21T08:15:00Z"),
    ),
    dateKey: "2026-12-21",
    heading: "Пн 21.12.2026",
    fetchedAt,
});

test("schedule page in a real browser", { timeout: 120000 }, async (t) => {
    let current = payload();
    let unavailable = false;
    let browser;
    const clients = new Set();
    const assets = {
        "/theme.js": ["theme.js", "text/javascript"],
        "/main.js": ["main.js", "text/javascript"],
        "/scheduleState.js": ["scheduleState.js", "text/javascript"],
        "/scheduleTableUpdate.js": [
            "scheduleTableUpdate.js",
            "text/javascript",
        ],
        "/main.css": ["main.css", "text/css"],
    };
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, "http://127.0.0.1");

        if (url.pathname === "/events") {
            res.writeHead(200, {
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-cache",
            });
            res.write(
                `data: ${JSON.stringify(unavailable ? { available: false, message: "Источник недоступен" } : current)}\n\n`,
            );
            clients.add(res);
            req.on("close", () => clients.delete(res));

            return;
        }

        if (assets[url.pathname]) {
            const [file, type] = assets[url.pathname];

            res.writeHead(200, { "Content-Type": `${type}; charset=utf-8` });
            res.end(
                await readFile(
                    new URL(`../../public/${file}`, import.meta.url),
                ),
            );

            return;
        }

        if (url.pathname === "/") {
            res.writeHead(unavailable ? 500 : 200, {
                "Content-Type": "text/html; charset=utf-8",
            });
            res.end(
                unavailable
                    ? initFinalHtml("", null, { available: false })
                    : initFinalHtml(current.html, day, current),
            );

            return;
        }

        res.writeHead(404).end();
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const publish = (data) => {
        current = data;

        for (const res of clients) {
            res.write(`data: ${JSON.stringify(data)}\n\n`);
        }
    };
    const errors = [];

    try {
        const executablePath = resolveBrowserExecutable(puppeteer);

        t.diagnostic(`Browser executable: ${executablePath}`);
        browser = await puppeteer.launch({
            headless: true,
            pipe: true,
            executablePath,
            args: [
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--disable-crash-reporter",
            ],
        });
        t.diagnostic(await browser.version());
        const page = await browser.newPage();

        page.on("pageerror", (error) => errors.push(error.message));
        await page.setViewport({ width: 1440, height: 900 });
        await page.goto(origin, { waitUntil: "domcontentloaded" });
        const ready = () =>
            page.waitForFunction(
                () =>
                    document.getElementById("connection-status").textContent ===
                    "Обновления подключены",
            );

        await ready();

        await t.test(
            "all twelve queues and five source statuses appear on first load",
            async () => {
                assert.equal(
                    await page.$eval("#queue-filter", (node) => node.open),
                    true,
                );
                assert.equal(
                    await page.$$eval(
                        "#queue-options input:checked",
                        (nodes) => nodes.length,
                    ),
                    12,
                );
                assert.equal(
                    await page.$$eval(
                        "thead [data-queue-code]:not([hidden])",
                        (nodes) => nodes.length,
                    ),
                    12,
                );
                assert.equal(
                    await page.$$eval("tbody tr", (nodes) => nodes.length),
                    48,
                );
                assert.equal(
                    await page.$$eval(
                        "[id]",
                        (nodes) =>
                            new Set(nodes.map((node) => node.id)).size ===
                            nodes.length,
                    ),
                    true,
                );
                assert.equal(
                    await page.$eval(
                        '[data-status="POSSIBLE_OUTAGE"] .status-dot',
                        (node) => getComputedStyle(node).backgroundColor,
                    ),
                    "rgb(250, 254, 185)",
                );
                assert.equal(
                    await page.$eval(
                        "#schedule-updated",
                        (node) => node.textContent,
                    ),
                    "Получен в 10:15",
                );
            },
        );

        await t.test(
            "status text is readable and markers align at the start of each column",
            async () => {
                const metrics = await page.$eval("tbody td", (cell) => {
                    const style = getComputedStyle(cell);
                    const chip = cell.querySelector(".status-chip");
                    const marker = cell.querySelector(".status-dot");

                    return {
                        font: parseFloat(style.fontSize),
                        alignment: style.textAlign,
                        offset:
                            chip.getBoundingClientRect().left -
                            cell.getBoundingClientRect().left,
                        padding: parseFloat(style.paddingLeft),
                        markerWidth: marker.getBoundingClientRect().width,
                        markerShadow: getComputedStyle(marker).boxShadow,
                    };
                });

                assert.ok(metrics.font >= 14 && metrics.font <= 16);
                assert.ok(["start", "left"].includes(metrics.alignment));
                assert.ok(Math.abs(metrics.offset - metrics.padding) < 1);
                assert.ok(
                    metrics.markerWidth >= 10 && metrics.markerWidth <= 12,
                );
                assert.notEqual(metrics.markerShadow, "none");
                const lefts = await page.$$eval(
                    'tbody [data-queue-code="1.1"] .status-dot',
                    (nodes) =>
                        nodes.map((node) => node.getBoundingClientRect().left),
                );

                assert.ok(Math.max(...lefts) - Math.min(...lefts) < 1);
            },
        );

        await t.test(
            "the filter panel defaults open and restores explicit open and closed preferences",
            async () => {
                await page.click("#queue-filter summary");
                await page.waitForFunction(
                    () =>
                        localStorage.getItem(
                            "notifications.schedule.filterOpen",
                        ) === "false",
                );
                await page.reload({ waitUntil: "domcontentloaded" });
                await ready();
                assert.equal(
                    await page.$eval("#queue-filter", (node) => node.open),
                    false,
                );
                publish(payload("2026-12-21T08:16:00.000Z"));
                await page.waitForFunction(
                    () =>
                        document.getElementById("schedule-updated").dateTime ===
                        "2026-12-21T08:16:00.000Z",
                );
                assert.equal(
                    await page.$eval("#queue-filter", (node) => node.open),
                    false,
                );
                await page.click("#queue-filter summary");
                await page.waitForFunction(
                    () =>
                        localStorage.getItem(
                            "notifications.schedule.filterOpen",
                        ) === "true",
                );
                await page.reload({ waitUntil: "domcontentloaded" });
                await ready();
                assert.equal(
                    await page.$eval("#queue-filter", (node) => node.open),
                    true,
                );
                await page.evaluate(() =>
                    localStorage.setItem(
                        "notifications.schedule.filterOpen",
                        "invalid",
                    ),
                );
                await page.reload({ waitUntil: "domcontentloaded" });
                await ready();
                assert.equal(
                    await page.$eval("#queue-filter", (node) => node.open),
                    true,
                );
            },
        );

        await t.test(
            "queues can be removed, restored and cleared with an explicit empty state",
            async () => {
                await page.click('#queue-options input[value="2.1"]');
                assert.equal(
                    await page.$$eval('[data-queue-code="2.1"]', (nodes) =>
                        nodes.every((node) => node.hidden),
                    ),
                    true,
                );
                await page.click("#clear-all");
                assert.equal(
                    await page.$eval("#empty-selection", (node) => node.hidden),
                    false,
                );
                assert.equal(
                    await page.$eval("#table-scroll", (node) => node.hidden),
                    true,
                );
                await page.click("#restore-all");
                assert.equal(
                    await page.$$eval(
                        "#queue-options input:checked",
                        (nodes) => nodes.length,
                    ),
                    12,
                );
            },
        );

        await t.test(
            "SSE preserves filters, focus and scroll while updating the real fetch timestamp",
            async () => {
                await page.setViewport({ width: 1024, height: 768 });
                await page.focus('#queue-options input[value="2.1"]');
                await page.keyboard.press("Space");
                await page.$eval("#table-scroll", (node) => {
                    node.scrollTop = 400;
                    node.scrollLeft = 60;
                });
                const before = await page.$eval("#table-scroll", (node) => ({
                    top: node.scrollTop,
                    left: node.scrollLeft,
                }));

                assert.ok(before.top > 0 && before.left > 0);
                publish(payload("2026-12-21T08:20:00.000Z"));
                await page.waitForFunction(
                    () =>
                        document.getElementById("schedule-updated")
                            .textContent === "Получен в 10:20",
                );
                assert.equal(
                    await page.$eval(
                        '#queue-options input[value="2.1"]',
                        (node) => node.checked,
                    ),
                    false,
                );
                assert.equal(
                    await page.evaluate(() => document.activeElement.value),
                    "2.1",
                );
                const after = await page.$eval("#table-scroll", (node) => ({
                    top: node.scrollTop,
                    left: node.scrollLeft,
                }));

                assert.deepEqual(after, before);
            },
        );

        await t.test(
            "metadata updates leave table nodes untouched while wheel scrolling continues",
            async () => {
                await page.evaluate(() => {
                    window.originalTable =
                        document.getElementById("schedule-table");
                    window.originalCell = document.querySelector("tbody td");
                    window.initialScrollTop =
                        document.getElementById("table-scroll").scrollTop;
                    window.tableMutations = 0;
                    window.tableObserver = new MutationObserver((records) => {
                        window.tableMutations += records.length;
                    });
                    window.tableObserver.observe(
                        document.getElementById("table-scroll"),
                        {
                            childList: true,
                            subtree: true,
                            attributes: true,
                        },
                    );
                });
                await page.mouse.move(600, 500);

                for (let minute = 21; minute < 25; minute++) {
                    await page.evaluate(() => {
                        window.wheelFinished = new Promise((resolve) => {
                            document
                                .getElementById("table-scroll")
                                .addEventListener("scrollend", resolve, {
                                    once: true,
                                });
                        });
                    });
                    publish(payload(`2026-12-21T08:${minute}:00.000Z`));
                    await page.mouse.wheel({ deltaY: 80 });
                    await page.waitForFunction(
                        (expected) =>
                            document.getElementById("schedule-updated")
                                .dateTime === expected,
                        {},
                        `2026-12-21T08:${minute}:00.000Z`,
                    );
                    await page.evaluate(() => window.wheelFinished);
                }

                assert.deepEqual(
                    await page.evaluate(() => {
                        window.tableObserver.disconnect();

                        return {
                            table:
                                window.originalTable ===
                                document.getElementById("schedule-table"),
                            cell:
                                window.originalCell ===
                                document.querySelector("tbody td"),
                            mutations: window.tableMutations,
                        };
                    }),
                    { table: true, cell: true, mutations: 0 },
                );
                assert.equal(
                    await page.evaluate(
                        () =>
                            document.getElementById("table-scroll").scrollTop >
                            window.initialScrollTop,
                    ),
                    true,
                );
            },
        );

        await t.test(
            "a changed status updates its cell without replacing the table or losing filters and scroll",
            async () => {
                const changedRows = structuredClone(rows);

                changedRows[24].values[2].className = "text-muted extra";
                await page.evaluate(() => {
                    const viewport = document.getElementById("table-scroll");

                    viewport.scrollTop = 600;
                    viewport.scrollLeft = 40;
                    window.originalTable =
                        document.getElementById("schedule-table");
                    window.originalRow =
                        document.querySelectorAll("tbody tr")[24];
                    window.originalCell = window.originalRow.querySelector(
                        '[data-queue-code="1.1"]',
                    );
                    window.beforePosition = [
                        viewport.scrollTop,
                        viewport.scrollLeft,
                    ];
                });
                publish(payload("2026-12-21T08:26:00.000Z", changedRows));
                await page.waitForFunction(
                    () =>
                        document.getElementById("schedule-updated").dateTime ===
                        "2026-12-21T08:26:00.000Z",
                );
                assert.deepEqual(
                    await page.evaluate(() => {
                        const viewport =
                            document.getElementById("table-scroll");
                        const row = document.querySelectorAll("tbody tr")[24];
                        const cell = row.querySelector(
                            '[data-queue-code="2.1"]',
                        );

                        return {
                            table:
                                window.originalTable ===
                                document.getElementById("schedule-table"),
                            row: window.originalRow === row,
                            untouchedCell:
                                window.originalCell ===
                                row.querySelector('[data-queue-code="1.1"]'),
                            status: cell.dataset.status,
                            hidden: cell.hidden,
                            scroll:
                                JSON.stringify(window.beforePosition) ===
                                JSON.stringify([
                                    viewport.scrollTop,
                                    viewport.scrollLeft,
                                ]),
                        };
                    }),
                    {
                        table: true,
                        row: true,
                        untouchedCell: true,
                        status: "SURE_OFF",
                        hidden: true,
                        scroll: true,
                    },
                );
            },
        );

        await t.test(
            "the current-time highlight moves to the new interval without replacing rows",
            async () => {
                await page.evaluate(() => {
                    window.oldCurrentRow =
                        document.getElementById("row-selected");
                    window.tableRows = [
                        ...document.querySelectorAll("tbody tr"),
                    ];
                });
                publish({
                    ...payload("2026-12-21T08:27:00.000Z"),
                    html: renderScheduleTable(
                        rows,
                        queues,
                        new Date("2026-12-21T08:45:00Z"),
                    ),
                });
                await page.waitForFunction(
                    () =>
                        document.getElementById("schedule-updated").dateTime ===
                        "2026-12-21T08:27:00.000Z",
                );
                assert.deepEqual(
                    await page.evaluate(() => ({
                        count: document.querySelectorAll("#row-selected")
                            .length,
                        moved:
                            window.oldCurrentRow !==
                            document.getElementById("row-selected"),
                        oldCurrent:
                            window.oldCurrentRow.hasAttribute("aria-current"),
                        oldClass:
                            window.oldCurrentRow.firstElementChild.classList.contains(
                                "table-row-box__time_current",
                            ),
                        rowsKept: window.tableRows.every(
                            (row, index) =>
                                row ===
                                document.querySelectorAll("tbody tr")[index],
                        ),
                    })),
                    {
                        count: 1,
                        moved: true,
                        oldCurrent: false,
                        oldClass: false,
                        rowsKept: true,
                    },
                );
            },
        );

        await t.test(
            "a changed queue catalog keeps focus and prior choices",
            async () => {
                publish({
                    ...payload("2026-12-21T08:21:00.000Z"),
                    html: renderScheduleTable(
                        rows,
                        queues.slice(0, 10),
                        new Date("2026-12-21T08:15:00Z"),
                    ),
                });
                await page.waitForFunction(
                    () =>
                        document.getElementById("queue-count").textContent ===
                        "9 из 10",
                );
                assert.equal(
                    await page.evaluate(() => document.activeElement.value),
                    "2.1",
                );
                publish(payload("2026-12-21T08:22:00.000Z"));
                await page.waitForFunction(
                    () =>
                        document.getElementById("queue-count").textContent ===
                        "11 из 12",
                );
                assert.equal(
                    await page.$eval(
                        '#queue-options input[value="6.2"]',
                        (node) => node.checked,
                    ),
                    true,
                );
                assert.equal(
                    await page.$eval(
                        '#queue-options input[value="2.1"]',
                        (node) => node.checked,
                    ),
                    false,
                );
                assert.equal(
                    await page.evaluate(() => document.activeElement.value),
                    "2.1",
                );
            },
        );

        await t.test(
            "source and connection failures hide stale data and recovery preserves the selection",
            async () => {
                publish({ available: false, message: "Источник недоступен" });
                await page.waitForFunction(
                    () => !document.getElementById("schedule-status").hidden,
                );
                assert.equal(
                    await page.$eval("#table-scroll", (node) => node.hidden),
                    true,
                );
                publish(payload("2026-12-21T08:25:00.000Z"));
                await ready();
                assert.equal(
                    await page.$eval(
                        '#queue-options input[value="2.1"]',
                        (node) => node.checked,
                    ),
                    false,
                );

                for (const res of clients) {
                    res.end();
                }

                await page.waitForFunction(() =>
                    document
                        .getElementById("schedule-status")
                        .textContent.includes("Соединение потеряно"),
                );
                await ready();
                assert.equal(
                    await page.$eval("#table-scroll", (node) => node.hidden),
                    false,
                );
            },
        );

        await t.test(
            "header, footer and time column remain fixed across viewport sizes and scroll",
            async () => {
                await page.click("#select-all");
                const sizes = [
                    [1700, 960],
                    [1440, 900],
                    [1024, 768],
                    [375, 740],
                    [320, 500],
                    [430, 740],
                    [844, 390],
                    [1440, 620],
                ];

                for (const [width, height] of sizes) {
                    await page.setViewport({ width, height });

                    for (const open of [false, true]) {
                        await page.$eval(
                            "#queue-filter",
                            (node, value) => {
                                node.open = value;
                            },
                            open,
                        );
                        await page.$eval("#table-scroll", (node) => {
                            node.scrollTop = 0;
                            node.scrollLeft = 0;
                        });
                        const geometry = () =>
                            page.evaluate(() => {
                                const rect = (selector) => {
                                    const node =
                                        document.querySelector(selector);
                                    const value = node.getBoundingClientRect();

                                    return {
                                        top: value.top,
                                        bottom: value.bottom,
                                        left: value.left,
                                        height: value.height,
                                    };
                                };

                                return {
                                    header: rect(".page-header"),
                                    footer: rect(".page-footer"),
                                    table: rect("#table-scroll"),
                                    time: rect("tbody .schedule-time"),
                                    width: document.documentElement.scrollWidth,
                                    height: document.documentElement
                                        .scrollHeight,
                                    scroll: scrollY,
                                };
                            });
                        const before = await geometry();

                        assert.ok(
                            before.width <= width && before.height <= height,
                            JSON.stringify({ width, height, open, before }),
                        );
                        assert.ok(
                            before.table.height >= 48,
                            JSON.stringify({ width, height, open, before }),
                        );
                        await page.$eval("#table-scroll", (node) => {
                            node.scrollTop = node.scrollHeight;
                            node.scrollLeft = node.scrollWidth;
                        });
                        const after = await geometry();

                        assert.deepEqual(after.header, before.header);
                        assert.deepEqual(after.footer, before.footer);
                        assert.ok(
                            Math.abs(after.time.left - before.time.left) < 1,
                        );
                        assert.equal(after.scroll, 0);
                        assert.ok(after.table.bottom <= after.footer.top);
                        const sticky = await page.$eval(
                            "thead th",
                            (node) => node.getBoundingClientRect().top,
                        );

                        assert.ok(Math.abs(sticky - after.table.top) < 2);
                    }
                }
            },
        );

        await t.test(
            "queue labels stick beside time only inside their own columns, including sparse filters",
            async () => {
                for (const [width, selected] of [
                    [1024, null],
                    [375, ["1.1", "2.1", "4.2", "6.2"]],
                ]) {
                    await page.setViewport({ width, height: 768 });
                    await page.$eval("#queue-filter", (node) => {
                        node.open = true;
                    });
                    await page.click("#select-all");

                    if (selected) {
                        for (const queue of queues) {
                            if (!selected.includes(queue.code)) {
                                await page.click(
                                    `#queue-options input[value="${queue.code}"]`,
                                );
                            }
                        }
                    }

                    await page.$eval("#queue-filter", (node) => {
                        node.open = false;
                    });

                    for (const theme of ["light", "dark"]) {
                        await page.select("#page-theme", theme);
                        const columns = await page.evaluate(() => {
                            const viewport =
                                document.getElementById("table-scroll");

                            viewport.scrollLeft = 0;
                            viewport.scrollTop = 400;
                            const time = document
                                .querySelector("thead .schedule-time")
                                .getBoundingClientRect();

                            return [
                                ...document.querySelectorAll(
                                    "thead [data-queue-code]:not([hidden])",
                                ),
                            ]
                                .slice(0, 2)
                                .map((cell) => ({
                                    code: cell.dataset.queueCode,
                                    start:
                                        cell.getBoundingClientRect().left -
                                        time.right,
                                    width: cell.getBoundingClientRect().width,
                                }));
                        });

                        for (const column of columns) {
                            await page.$eval(
                                "#table-scroll",
                                (node, left) => {
                                    node.scrollLeft = left;
                                },
                                column.start + column.width * 0.4,
                            );
                            const metrics = await page.evaluate((code) => {
                                const cell = [
                                    ...document.querySelectorAll(
                                        "thead [data-queue-code]",
                                    ),
                                ].find(
                                    (node) => node.dataset.queueCode === code,
                                );
                                const label = cell.querySelector(
                                    ".queue-heading-label",
                                );
                                const time = document
                                    .querySelector("thead .schedule-time")
                                    .getBoundingClientRect();
                                const bodyTime = document
                                    .querySelector("tbody .schedule-time")
                                    .getBoundingClientRect();
                                const viewport = document
                                    .getElementById("table-scroll")
                                    .getBoundingClientRect();

                                return {
                                    cellLeft: cell.getBoundingClientRect().left,
                                    labelLeft:
                                        label.getBoundingClientRect().left,
                                    labelTop: label.getBoundingClientRect().top,
                                    timeRight: time.right,
                                    padding: parseFloat(
                                        getComputedStyle(cell).paddingLeft,
                                    ),
                                    timeLeft: time.left,
                                    bodyTimeLeft: bodyTime.left,
                                    viewportTop: viewport.top,
                                };
                            }, column.code);

                            assert.ok(
                                metrics.cellLeft < metrics.timeRight,
                                JSON.stringify({
                                    width,
                                    theme,
                                    column,
                                    metrics,
                                }),
                            );
                            assert.ok(
                                Math.abs(
                                    metrics.labelLeft -
                                        metrics.timeRight -
                                        metrics.padding,
                                ) < 2,
                                JSON.stringify({
                                    width,
                                    theme,
                                    column,
                                    metrics,
                                }),
                            );
                            assert.ok(
                                Math.abs(
                                    metrics.timeLeft - metrics.bodyTimeLeft,
                                ) < 1,
                            );
                            assert.ok(
                                metrics.labelTop >= metrics.viewportTop &&
                                    metrics.labelTop < metrics.viewportTop + 44,
                            );
                            await page.$eval(
                                "#table-scroll",
                                (node, left) => {
                                    node.scrollLeft = left;
                                },
                                column.start + column.width - 4,
                            );
                            const boundary = await page.evaluate((code) => {
                                const cell = [
                                    ...document.querySelectorAll(
                                        "thead [data-queue-code]",
                                    ),
                                ].find(
                                    (node) => node.dataset.queueCode === code,
                                );

                                return {
                                    labelRight: cell
                                        .querySelector(".queue-heading-label")
                                        .getBoundingClientRect().right,
                                    cellRight:
                                        cell.getBoundingClientRect().right,
                                    timeRight: document
                                        .querySelector("thead .schedule-time")
                                        .getBoundingClientRect().right,
                                };
                            }, column.code);

                            assert.ok(
                                boundary.labelRight <= boundary.cellRight + 1,
                                JSON.stringify({
                                    width,
                                    theme,
                                    column,
                                    boundary,
                                }),
                            );
                            assert.ok(
                                boundary.labelRight <= boundary.timeRight + 1,
                                JSON.stringify({
                                    width,
                                    theme,
                                    column,
                                    boundary,
                                }),
                            );
                        }
                    }
                }

                await page.setViewport({ width: 1440, height: 900 });
                await page.$eval("#queue-filter", (node) => {
                    node.open = true;
                });
                await page.click("#select-all");
            },
        );

        await t.test(
            "status chips stick inside their cells, including missing data and the current interval",
            async () => {
                const partial = structuredClone(rows);

                partial[5].values = partial[5].values.filter(
                    (cell) => cell.content !== "1.1",
                );
                publish(payload("2026-12-21T08:46:00.000Z", partial));
                await page.waitForFunction(
                    () =>
                        document.getElementById("schedule-updated").dateTime ===
                        "2026-12-21T08:46:00.000Z",
                );

                for (const width of [1024, 375]) {
                    await page.setViewport({ width, height: 768 });
                    await page.$eval("#queue-filter", (node) => {
                        node.open = false;
                    });

                    for (const theme of ["light", "dark"]) {
                        await page.select("#page-theme", theme);
                        const space = await page.evaluate(() => {
                            const viewport =
                                document.getElementById("table-scroll");

                            viewport.scrollTop = 400;
                            viewport.scrollLeft = 0;
                            const cell = document.querySelector(
                                'tbody [data-queue-code="1.1"]',
                            );
                            const padding = parseFloat(
                                getComputedStyle(cell).paddingLeft,
                            );
                            const widths = [
                                ...document.querySelectorAll(
                                    'tbody [data-queue-code="1.1"] .status-chip',
                                ),
                            ].map((chip) => chip.getBoundingClientRect().width);

                            return {
                                column: cell.getBoundingClientRect().width,
                                travel:
                                    cell.getBoundingClientRect().width -
                                    2 * padding -
                                    Math.max(...widths),
                            };
                        });

                        assert.ok(
                            space.travel > 2,
                            JSON.stringify({ width, theme, space }),
                        );
                        await page.$eval(
                            "#table-scroll",
                            (node, left) => {
                                node.scrollLeft = left;
                            },
                            Math.floor(space.travel / 2),
                        );
                        const inside = await page.evaluate(() => {
                            const time = document
                                .querySelector("thead .schedule-time")
                                .getBoundingClientRect();
                            const heading = document
                                .querySelector(
                                    'thead [data-queue-code="1.1"] .queue-heading-label',
                                )
                                .getBoundingClientRect();

                            return [
                                ...document.querySelectorAll(
                                    'tbody [data-queue-code="1.1"]',
                                ),
                            ].map((cell) => ({
                                left: cell
                                    .querySelector(".status-chip")
                                    .getBoundingClientRect().left,
                                expected:
                                    time.right +
                                    parseFloat(
                                        getComputedStyle(cell).paddingLeft,
                                    ),
                                heading: heading.left,
                            }));
                        });

                        assert.ok(
                            inside.every(
                                (chip) =>
                                    Math.abs(chip.left - chip.expected) < 2 &&
                                    Math.abs(chip.left - chip.heading) < 2,
                            ),
                            JSON.stringify({ width, theme, inside }),
                        );
                        await page.$eval(
                            "#table-scroll",
                            (node, left) => {
                                node.scrollLeft = left;
                            },
                            space.column - 4,
                        );
                        assert.equal(
                            await page.evaluate(() => {
                                const time = document
                                    .querySelector("thead .schedule-time")
                                    .getBoundingClientRect();

                                return [
                                    ...document.querySelectorAll(
                                        'tbody [data-queue-code="1.1"]',
                                    ),
                                ].every((cell) => {
                                    const chip = cell
                                        .querySelector(".status-chip")
                                        .getBoundingClientRect();

                                    return (
                                        chip.right <=
                                            cell.getBoundingClientRect().right +
                                                1 &&
                                        chip.right <= time.right + 1
                                    );
                                });
                            }),
                            true,
                        );
                        assert.equal(
                            await page.$eval(
                                ".schedule-cell--missing .status-chip",
                                (chip) => chip.textContent,
                            ),
                            "нет данных",
                        );
                    }
                }

                publish(payload("2026-12-21T08:47:00.000Z"));
                await page.waitForFunction(
                    () =>
                        document.getElementById("schedule-updated").dateTime ===
                        "2026-12-21T08:47:00.000Z",
                );
                await page.setViewport({ width: 1440, height: 900 });
            },
        );

        await t.test(
            "a restored subset keeps its width after the first SSE and subsequent metadata updates",
            async () => {
                await page.setViewport({ width: 1024, height: 768 });
                await page.$eval("#queue-filter", (node) => {
                    node.open = true;
                });
                await page.click("#select-all");

                for (const queue of queues) {
                    if (!["1.2", "2.1", "2.2"].includes(queue.code)) {
                        await page.click(
                            `#queue-options input[value="${queue.code}"]`,
                        );
                    }
                }

                await page.$eval("#queue-filter", (node) => {
                    node.open = false;
                });
                const dimensions = () =>
                    page.evaluate(() => {
                        const viewport =
                            document.getElementById("table-scroll");
                        const table = document.getElementById("schedule-table");

                        return {
                            cssCount:
                                table.style.getPropertyValue(
                                    "--visible-queues",
                                ),
                            table: Math.round(
                                table.getBoundingClientRect().width,
                            ),
                            viewport: viewport.clientWidth,
                            scroll: viewport.scrollWidth,
                            columns: [
                                ...table.querySelectorAll(
                                    "thead [data-queue-code]:not([hidden])",
                                ),
                            ].map((cell) =>
                                Math.round(cell.getBoundingClientRect().width),
                            ),
                        };
                    });
                const before = await dimensions();

                assert.equal(before.cssCount, "3");
                assert.equal(before.table, before.viewport);
                assert.equal(before.scroll, before.viewport);
                await page.reload({ waitUntil: "domcontentloaded" });
                await ready();
                assert.deepEqual(await dimensions(), before);
                publish({ ...current, fetchedAt: "2026-12-21T08:48:00.000Z" });
                await page.waitForFunction(
                    () =>
                        document.getElementById("schedule-updated").dateTime ===
                        "2026-12-21T08:48:00.000Z",
                );
                assert.deepEqual(await dimensions(), before);
                publish({
                    ...current,
                    html: current.html.replace(
                        'data-row-count="48"',
                        'data-row-count="48" data-source-revision="next"',
                    ),
                    fetchedAt: "2026-12-21T08:49:00.000Z",
                });
                await page.waitForFunction(
                    () =>
                        document.getElementById("schedule-updated").dateTime ===
                        "2026-12-21T08:49:00.000Z",
                );
                assert.deepEqual(await dimensions(), before);
                assert.equal(
                    await page.$eval(
                        "#schedule-table",
                        (table) => table.dataset.sourceRevision,
                    ),
                    "next",
                );
                await page.$eval("#queue-filter", (node) => {
                    node.open = true;
                });
                await page.click("#select-all");
                await page.setViewport({ width: 1440, height: 900 });
            },
        );

        await t.test(
            "current-time navigation, themes and persisted queue choices work",
            async () => {
                await page.setViewport({ width: 1440, height: 900 });
                await page.$eval("#queue-filter", (node) => {
                    node.open = false;
                });
                await page.click("#go-current");
                const position = await page.evaluate(() => ({
                    row: document
                        .getElementById("row-selected")
                        .getBoundingClientRect().top,
                    viewport: document
                        .getElementById("table-scroll")
                        .getBoundingClientRect().top,
                }));

                assert.ok(
                    position.row > position.viewport &&
                        position.row < position.viewport + 100,
                );
                await page.select("#page-theme", "dark");
                assert.equal(
                    await page.$eval("html", (node) => node.dataset.theme),
                    "dark",
                );
                await page.$eval("#queue-filter", (node) => {
                    node.open = true;
                });
                await page.click('#queue-options input[value="2.1"]');
                await page.reload({ waitUntil: "domcontentloaded" });
                await ready();
                assert.equal(
                    await page.$eval(
                        '#queue-options input[value="2.1"]',
                        (node) => node.checked,
                    ),
                    false,
                );
                assert.equal(
                    await page.$$eval(
                        "#queue-options input:checked",
                        (nodes) => nodes.length,
                    ),
                    11,
                );
                await page.$eval("#queue-filter", (node) => {
                    node.open = true;
                });
                await page.click("#clear-all");
                await page.reload({ waitUntil: "domcontentloaded" });
                await ready();
                assert.equal(
                    await page.$$eval(
                        "#queue-options input:checked",
                        (nodes) => nodes.length,
                    ),
                    0,
                );
                assert.equal(
                    await page.$eval("html", (node) => node.dataset.theme),
                    "dark",
                );
                assert.equal(
                    await page.$eval("#empty-selection", (node) => node.hidden),
                    false,
                );
                await page.click("#restore-all");
            },
        );

        await t.test(
            "hover highlights an entire row in both themes without overriding the current interval",
            async () => {
                await page.setViewport({ width: 1440, height: 900 });
                await page.$eval("#table-scroll", (node) => {
                    node.scrollTop = 0;
                    node.scrollLeft = 0;
                });

                for (const theme of ["light", "dark"]) {
                    await page.select("#page-theme", theme);
                    const normalRow = "tbody tr:not(#row-selected):first-child";
                    const colors = () =>
                        page.$$eval(`${normalRow} > *`, (nodes) =>
                            nodes.map(
                                (node) =>
                                    getComputedStyle(node).backgroundColor,
                            ),
                        );

                    await page.mouse.move(0, 0);
                    const before = await colors();

                    await page.hover(`${normalRow} td`);
                    const hovered = await colors();

                    assert.ok(hovered.every((color) => color === hovered[0]));
                    assert.notEqual(hovered[0], before[0]);
                    await page.click("#go-current");
                    await page.mouse.move(0, 0);
                    const current = () =>
                        page.$$eval("#row-selected > *", (nodes) =>
                            nodes.map(
                                (node) =>
                                    getComputedStyle(node).backgroundColor,
                            ),
                        );
                    const highlighted = await current();

                    await page.hover("#row-selected td");
                    assert.deepEqual(await current(), highlighted);
                    assert.notEqual(hovered[0], highlighted[0]);
                }
            },
        );

        await t.test(
            "invalid persisted choices fall back safely and an unavailable shell preserves valid choices",
            async () => {
                await page.evaluate(() =>
                    localStorage.setItem(
                        "notifications.schedule.queues",
                        "broken-json",
                    ),
                );
                await page.reload({ waitUntil: "domcontentloaded" });
                await ready();
                assert.equal(
                    await page.$$eval(
                        "#queue-options input:checked",
                        (nodes) => nodes.length,
                    ),
                    12,
                );
                await page.$eval("#queue-filter", (node) => {
                    node.open = true;
                });
                await page.click('#queue-options input[value="2.1"]');
                unavailable = true;
                await page.reload({ waitUntil: "domcontentloaded" });
                await page.waitForFunction(
                    () => document.body.dataset.available === "false",
                );
                assert.equal(
                    await page.evaluate(() =>
                        JSON.parse(
                            localStorage.getItem(
                                "notifications.schedule.queues",
                            ),
                        ).selected.includes("2.1"),
                    ),
                    false,
                );
                unavailable = false;
                publish(payload("2026-12-21T08:28:00.000Z"));
                await ready();
                assert.equal(
                    await page.$eval(
                        '#queue-options input[value="2.1"]',
                        (node) => node.checked,
                    ),
                    false,
                );
                await page.$eval("#queue-filter", (node) => {
                    node.open = true;
                });
                await page.click("#select-all");
            },
        );

        await t.test(
            "empty schedules and a recoverable HTTP 500 shell have explicit states",
            async () => {
                publish(payload("2026-12-21T08:30:00.000Z", []));
                await page.waitForFunction(
                    () => !document.getElementById("empty-schedule").hidden,
                );
                unavailable = true;
                await page.reload({ waitUntil: "domcontentloaded" });
                await page.waitForFunction(
                    () => document.body.dataset.available === "false",
                );
                unavailable = false;
                publish(payload("2026-12-21T08:35:00.000Z"));
                await ready();
                assert.equal(
                    await page.$$eval(
                        "#queue-options input:checked",
                        (nodes) => nodes.length,
                    ),
                    12,
                );
                assert.equal(
                    await page.$eval("#table-scroll", (node) => node.hidden),
                    false,
                );
            },
        );

        await t.test(
            "system themes and manual themes work with blocked persistent storage",
            async () => {
                const isolated = await browser.newPage();

                isolated.on("pageerror", (error) => errors.push(error.message));
                await isolated.evaluateOnNewDocument(() => {
                    Object.defineProperty(window, "localStorage", {
                        get() {
                            throw new Error("Storage disabled");
                        },
                    });
                });
                await isolated.emulateMediaFeatures([
                    { name: "prefers-color-scheme", value: "dark" },
                ]);
                await isolated.goto(origin, { waitUntil: "domcontentloaded" });
                await isolated.waitForFunction(
                    () => document.documentElement.dataset.theme === "dark",
                );
                assert.equal(
                    await isolated.$eval("#queue-filter", (node) => node.open),
                    true,
                );
                await isolated.click("#queue-filter summary");
                assert.equal(
                    await isolated.$eval("#queue-filter", (node) => node.open),
                    false,
                );
                await isolated.click("#queue-filter summary");
                assert.equal(
                    await isolated.$eval("#queue-filter", (node) => node.open),
                    true,
                );
                await isolated.select("#page-theme", "light");
                assert.equal(
                    await isolated.$eval("html", (node) => node.dataset.theme),
                    "light",
                );
                await isolated.select("#page-theme", "system");
                await isolated.waitForFunction(
                    () => document.documentElement.dataset.theme === "dark",
                );
                await isolated.emulateMediaFeatures([
                    { name: "prefers-color-scheme", value: "light" },
                ]);
                await isolated.waitForFunction(
                    () => document.documentElement.dataset.theme === "light",
                );
                await isolated.$eval("#queue-filter", (node) => {
                    node.open = true;
                });
                await isolated.click('#queue-options input[value="2.1"]');
                assert.equal(
                    await isolated.$eval(
                        '#queue-options input[value="2.1"]',
                        (node) => node.checked,
                    ),
                    false,
                );
                await isolated.close();
            },
        );

        await t.test(
            "a burst uses the latest frame and a source error cancels any queued success",
            async () => {
                const first = payload("2026-12-21T08:41:00.000Z");
                const last = payload("2026-12-21T08:42:00.000Z");

                current = last;

                for (const res of clients) {
                    res.write(
                        `data: ${JSON.stringify(first)}\n\ndata: ${JSON.stringify(last)}\n\n`,
                    );
                }

                await page.waitForFunction(
                    () =>
                        document.getElementById("schedule-updated").dateTime ===
                        "2026-12-21T08:42:00.000Z",
                );

                for (const res of clients) {
                    res.write(
                        `data: ${JSON.stringify(first)}\n\ndata: {"available":false}\n\n`,
                    );
                }

                await page.waitForFunction(
                    () => document.body.dataset.available === "false",
                );
                await page.evaluate(
                    () =>
                        new Promise((resolve) =>
                            requestAnimationFrame(() =>
                                requestAnimationFrame(resolve),
                            ),
                        ),
                );
                assert.equal(
                    await page.$eval("#table-scroll", (node) => node.hidden),
                    true,
                );
                publish(last);
                await ready();
            },
        );

        await t.test(
            "incomplete table frames hide stale data and the next valid frame recovers",
            async () => {
                publish({ ...payload(), html: "<p>broken table</p>" });
                await page.waitForFunction(
                    () => document.body.dataset.available === "false",
                );
                publish(payload("2026-12-21T08:43:00.000Z"));
                await ready();
                assert.equal(
                    await page.$eval("#table-scroll", (node) => node.hidden),
                    false,
                );
            },
        );

        await t.test(
            "a malformed SSE frame hides data and a later valid frame recovers",
            async () => {
                for (const res of clients) {
                    res.write("data: invalid-json\n\n");
                }

                await page.waitForFunction(() =>
                    document
                        .getElementById("schedule-status")
                        .textContent.includes("Не удалось прочитать"),
                );
                assert.equal(
                    await page.$eval("#table-scroll", (node) => node.hidden),
                    true,
                );
                publish(payload("2026-12-21T08:40:00.000Z"));
                await ready();
                assert.equal(
                    await page.$eval("#table-scroll", (node) => node.hidden),
                    false,
                );
            },
        );

        await t.test(
            "the first paint uses the chosen theme while main.js is still loading",
            async () => {
                const scenarios = [
                    { saved: "dark", system: "light", expected: "dark" },
                    { saved: "light", system: "dark", expected: "light" },
                    { saved: "system", system: "dark", expected: "dark" },
                    { saved: null, system: "dark", expected: "dark" },
                    { saved: null, system: "light", expected: "light" },
                    { saved: "invalid", system: "dark", expected: "dark" },
                    { blocked: true, system: "dark", expected: "dark" },
                ];

                for (const scenario of scenarios) {
                    const probe = await browser.newPage();
                    let held;
                    let navigation;

                    await probe.bringToFront();
                    probe.on("pageerror", (error) =>
                        errors.push(error.message),
                    );
                    await probe.emulateMediaFeatures([
                        {
                            name: "prefers-color-scheme",
                            value: scenario.system,
                        },
                    ]);
                    await probe.evaluateOnNewDocument((config) => {
                        if (config.blocked) {
                            Object.defineProperty(window, "localStorage", {
                                get() {
                                    throw new Error("Storage disabled");
                                },
                            });

                            return;
                        }

                        if (config.saved === null) {
                            localStorage.removeItem(
                                "notifications.schedule.theme",
                            );
                        } else {
                            localStorage.setItem(
                                "notifications.schedule.theme",
                                config.saved,
                            );
                        }
                    }, scenario);
                    await probe.setRequestInterception(true);
                    probe.on("request", async (request) => {
                        if (new URL(request.url()).pathname !== "/main.js") {
                            await request.continue();
                        }
                    });
                    const blocked = probe.waitForRequest(
                        (request) =>
                            new URL(request.url()).pathname === "/main.js",
                    );

                    try {
                        navigation = probe.goto(origin, {
                            waitUntil: "domcontentloaded",
                        });
                        held = await blocked;
                        await probe.waitForFunction(() =>
                            performance
                                .getEntriesByType("paint")
                                .some(
                                    (entry) =>
                                        entry.name === "first-contentful-paint",
                                ),
                        );
                        const palette = () =>
                            probe.evaluate(() => ({
                                theme: document.documentElement.dataset.theme,
                                background: getComputedStyle(document.body)
                                    .backgroundColor,
                                canvas: getComputedStyle(
                                    document.documentElement,
                                ).backgroundColor,
                                colorScheme: getComputedStyle(
                                    document.documentElement,
                                ).colorScheme,
                            }));
                        const before = await palette();
                        const expectedColor =
                            scenario.expected === "dark"
                                ? "rgb(16, 26, 23)"
                                : "rgb(243, 245, 242)";

                        assert.deepEqual(
                            before,
                            {
                                theme: scenario.expected,
                                background: expectedColor,
                                canvas: expectedColor,
                                colorScheme: scenario.expected,
                            },
                            JSON.stringify(scenario),
                        );
                        await held.continue();
                        held = null;
                        await navigation;
                        assert.deepEqual(
                            await palette(),
                            before,
                            JSON.stringify(scenario),
                        );
                        assert.equal(
                            await probe.$eval(
                                "#page-theme",
                                (picker) => picker.value,
                            ),
                            ["light", "dark", "system"].includes(scenario.saved)
                                ? scenario.saved
                                : "system",
                        );
                    } finally {
                        if (held) {
                            await held.continue();
                        }

                        await navigation?.catch(() => {});
                        await probe.close();
                    }
                }
            },
        );

        await t.test("the page raises no JavaScript errors", () =>
            assert.deepEqual(errors, []),
        );

        if (process.env.NOTIFICATIONS_PAGE_SCREENSHOTS) {
            const directory = path.resolve(
                process.env.NOTIFICATIONS_PAGE_SCREENSHOTS,
            );

            await mkdir(directory, { recursive: true });

            for (const theme of ["light", "dark"]) {
                await page.select("#page-theme", theme);

                for (const [width, height] of [
                    [1440, 900],
                    [375, 740],
                ]) {
                    await page.setViewport({ width, height });
                    await page.$eval("#queue-filter", (node) => {
                        node.open = false;
                    });
                    await page.$eval("#table-scroll", (node) => {
                        node.scrollTop = 0;
                        node.scrollLeft = 0;
                    });
                    await page.screenshot({
                        path: path.join(
                            directory,
                            `schedule-${theme}-${width}.png`,
                        ),
                    });
                    await page.$eval("#table-scroll", (node) => {
                        node.scrollTop = 400;
                        node.scrollLeft = 56;
                    });
                    await page.screenshot({
                        path: path.join(
                            directory,
                            `schedule-sticky-${theme}-${width}.png`,
                        ),
                    });
                }
            }
        }
    } finally {
        if (browser) {
            await browser.close();
        }

        for (const res of clients) {
            res.end();
        }

        await new Promise((resolve) => server.close(resolve));
    }
});
