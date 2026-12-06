import { readFileSync } from "node:fs";
import vm from "node:vm";

import { expect, jest, test } from "@jest/globals";

const script = readFileSync(
    new URL("../../../public/main.js", import.meta.url),
    "utf8",
);

function page() {
    const table = { outerHTML: "old table", hidden: false };
    const heading = { textContent: "old heading" };
    const status = { textContent: "", hidden: true };
    const window = { location: { reload: jest.fn() } };
    let stream;
    const context = {
        window,
        document: {
            getElementById: (id) =>
                ({ "schedule-heading": heading, "schedule-status": status })[
                    id
                ] ?? null,
            querySelector: () => table,
        },
        EventSource: class {
            constructor() {
                stream = this;
            }
        },
    };

    vm.runInNewContext(script, context);

    return { table, heading, status, window, stream };
}

test("a page without an active row can finish loading", () => {
    const p = page();

    expect(() => p.window.onload()).not.toThrow();
});

test("an update replaces the table and its date heading together", () => {
    const p = page();

    p.stream.onmessage({
        data: JSON.stringify({
            available: true,
            html: "new table",
            heading: "new day",
        }),
    });
    expect(p.table.outerHTML).toBe("new table");
    expect(p.heading.textContent).toBe("new day");
    expect(p.status.hidden).toBe(true);
});

test("a source failure hides old data and a later success restores the table", () => {
    const p = page();

    p.stream.onmessage({
        data: JSON.stringify({
            available: false,
            message: "Source unavailable",
        }),
    });
    expect(p.table.hidden).toBe(true);
    expect(p.status.textContent).toBe("Source unavailable");
    expect(p.status.hidden).toBe(false);

    p.stream.onmessage({
        data: JSON.stringify({
            available: true,
            html: "fresh",
            heading: "today",
        }),
    });
    expect(p.table.hidden).toBe(false);
    expect(p.status.hidden).toBe(true);
});

test("connection loss hides old data without starting a reload loop", () => {
    const p = page();

    p.stream.onerror();
    expect(p.table.hidden).toBe(true);
    expect(p.status.hidden).toBe(false);
    expect(p.window.location.reload).not.toHaveBeenCalled();
});
