import { afterAll, beforeEach, expect, jest, test } from "@jest/globals";

const env = {
    STATUS_ENABLE: "on",
    STATUS_PROBABLY: "maybe",
    STATUS_OFF: "off",
    STATUS_SURE_OFF: "extra",
    STATUS_POSSIBLE_OUTAGE: "possible",
    WEBSITE_URL: "https://schedule.example",
};
const original = Object.fromEntries(
    Object.keys(env).map((key) => [key, process.env[key]]),
);
let render, shell;
const date = new Date("2026-12-21T08:15:00Z");
const day = { day: "Пн", modifiedDate: "21", modifiedMonth: "12", year: 2026 };

beforeEach(async () => {
    jest.resetModules();
    Object.assign(process.env, env);
    ({ renderScheduleTable: render } =
        await import("../../../utils/htmlUtils/scheduleTable.js"));
    ({ initFinalHtml: shell } =
        await import("../../../utils/htmlUtils/initFinalHtml.js"));
});
afterAll(() => {
    for (const [key, value] of Object.entries(original)) {
        if (value === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = value;
        }
    }
});
const row = (time, values) => ({ time, values });
const cell = (content, className = "on") => ({ content, className });

test("headers identify every queue and reordered source cells remain in their columns", () => {
    const html = render(
        [row("10:00-10:30", [cell("2.1", "possible"), cell("1.1", "off")])],
        [{ code: "2.1" }, { code: "1.1" }],
        date,
    );
    const header = html.split("<tbody>")[0];

    expect(header.indexOf('data-queue-code="1.1"')).toBeLessThan(
        header.indexOf('data-queue-code="2.1"'),
    );
    expect(html).toMatch(/data-queue-code="1.1" data-status="OFF"/);
    expect(html).toMatch(/data-queue-code="2.1" data-status="POSSIBLE_OUTAGE"/);
    expect(header).toContain('scope="col"');
    expect(html).toContain('scope="row"');
});

test("all five source statuses keep a visible word and a full accessible label", () => {
    const selectors = ["on", "maybe", "possible", "off", "extra"];
    const html = render(
        [
            row(
                "10:00-10:30",
                selectors.map((value, i) => cell(String(i), value)),
            ),
        ],
        selectors.map((_, i) => ({ code: String(i) })),
        date,
    );

    for (const label of [
        "Есть свет",
        "Электроснабжение возможно",
        "Возможное отключение",
        "Плановое отключение",
        "Дополнительное отключение",
    ]) {
        expect(html).toContain(label);
    }

    expect(html).toContain("--status-color: #fafeb9");
});

test("row identifiers stay unique and exactly the active interval is marked", () => {
    const html = render(
        [row("10:00-10:30", [cell("1.1")]), row("10:30-11:00", [cell("1.1")])],
        [{ code: "1.1" }],
        date,
    );
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);

    expect(new Set(ids).size).toBe(ids.length);
    expect(html.match(/aria-current="time"/g)).toHaveLength(1);
});

test("a missing cell is explicitly unknown rather than shifted or shown as powered", () => {
    const html = render(
        [row("10:00-10:30", [cell("2.1", "off")])],
        [{ code: "1.1" }, { code: "2.1" }],
        date,
    );

    expect(html).toContain('data-queue-code="1.1" title="Нет данных"');
    expect(html).toContain('data-queue-code="2.1" data-status="OFF"');
});

test("ambiguous and unknown source statuses are still rejected", () => {
    expect(() =>
        render(
            [row("10:00-10:30", [cell("1.1"), cell("1.1")])],
            [{ code: "1.1" }],
            date,
        ),
    ).toThrow(TypeError);
    expect(() =>
        render(
            [row("10:00-10:30", [cell("1.1", "invalid")])],
            [{ code: "1.1" }],
            date,
        ),
    ).toThrow(TypeError);
});

test("untrusted queue labels and headings are escaped in text and attributes", () => {
    const code = '1.1"><img src=x onerror=alert(1)>';
    const html = render([row("10:00-10:30", [cell(code)])], [{ code }], date);
    const page = shell(html, day, { heading: "<svg onload=alert(1)>" });

    expect(page).not.toContain("<img");
    expect(page).not.toContain("<svg");
    expect(page).toContain("&lt;svg");
});

test("empty schedules and unavailable shells do not invent powered intervals", () => {
    const table = render([], [{ code: "1.1" }], date);

    expect(table).toContain('data-row-count="0"');
    const page = shell("", null, { available: false });

    expect(page).toContain('data-available="false"');
    expect(page).toContain("График временно недоступен");
    expect(page).not.toContain('id="schedule-table"');
});

test("the page contains a viewport, a stable shell and a safe source link", () => {
    const page = shell("<table></table>", day, {
        fetchedAt: "2026-12-21T08:15:00.000Z",
    });

    expect(page).toContain('name="viewport"');
    expect(page).toContain('lang="ru"');
    expect(page).toContain('class="page-header"');
    expect(page).toContain('class="page-footer"');
    const bootstrap = page.indexOf('<script src="/theme.js"></script>');

    expect(bootstrap).toBeGreaterThan(-1);
    expect(bootstrap).toBeLessThan(page.indexOf('rel="stylesheet"'));
    expect(page).toContain("Получен в 10:15");
    expect(page).toContain('href="https://schedule.example/"');
});
