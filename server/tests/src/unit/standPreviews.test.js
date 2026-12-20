import { afterEach, beforeEach, expect, test } from "@jest/globals";

import { buildTelegramMessages } from "../../../utils/telegramMessages.js";
import { scheduleLine } from "../../../utils/scheduleComparison.js";
import { recordDevScenario } from "../../helpers/recordDevScenario.js";

let variants;
const segment = (start, end, status) => ({ start, end, status });
const block = (code, segments) => ({ code, lines: segments.map(scheduleLine) });

function compare(blocks) {
    const compact = buildTelegramMessages("Сегодня · 04.12.2026", blocks);
    const detailed = buildTelegramMessages("Сегодня · 04.12.2026", blocks, {
        style: "detailed",
    });

    variants = {
        compact: compact.map((part) => ({
            text: part.text,
            html: true,
            preview: true,
        })),
        detailed: detailed.map((part) => ({
            text: part.text,
            html: true,
            preview: true,
        })),
    };

    return { compact, detailed };
}
beforeEach(() => {
    variants = undefined;
});
afterEach(async () => {
    await recordDevScenario({
        name: expect.getState().currentTestName,
        variants,
    });
});

test("possible outage preview distinguishes all five statuses", () => {
    const { compact, detailed } = compare([
        block("2.1", [
            segment(600, 630, "ENABLE"),
            segment(630, 660, "POSSIBLE_OUTAGE"),
            segment(660, 690, "PROBABLY"),
            segment(690, 720, "OFF"),
            segment(720, 750, "SURE_OFF"),
        ]),
    ]);

    expect(compact[0].text).toContain("10:30–11:00  🟡 риск");
    expect(compact[0].text).toContain("\n🟡 Возможное отключение\n");
    expect(compact[0].text).toContain("🟠 Электроснабжение возможно");
    expect(detailed[0].text).toContain("10:30–11:00  🟡 Возможное отключение");
    expect(compact[0].visibleLength).toBeLessThanOrEqual(4096);
});

test("possible outage previews respect the limit across all queues", () => {
    const statuses = [
        "ENABLE",
        "POSSIBLE_OUTAGE",
        "PROBABLY",
        "OFF",
        "SURE_OFF",
    ];
    const blocks = Array.from({ length: 12 }, (_, index) =>
        block(
            `${Math.floor(index / 2) + 1}.${(index % 2) + 1}`,
            Array.from({ length: 48 }, (_, slot) =>
                segment(
                    slot * 30,
                    (slot + 1) * 30,
                    statuses[slot % statuses.length],
                ),
            ),
        ),
    );
    const { compact, detailed } = compare(blocks);

    for (const parts of [compact, detailed]) {
        expect(
            parts.every(
                (part) =>
                    part.visibleLength <= 4096 && part.queueCodes.length <= 3,
            ),
        ).toBe(true);
        expect(new Set(parts.flatMap((part) => part.queueCodes)).size).toBe(12);
        expect(
            parts.flatMap(
                (part) => part.text.match(/\d{2}:\d{2}–\d{2}:\d{2}/g) ?? [],
            ),
        ).toHaveLength(576);
        expect(
            parts.some((part) => part.text.includes("Возможное отключение")),
        ).toBe(true);
    }
});

test("mobile reference preserves all intervals", () => {
    const blocks = [
        block("4.1", [
            segment(780, 960, "ENABLE"),
            segment(960, 990, "PROBABLY"),
            segment(990, 1140, "OFF"),
            segment(1140, 1170, "PROBABLY"),
            segment(1170, 1440, "ENABLE"),
        ]),
        block("4.2", [
            segment(780, 960, "PROBABLY"),
            segment(960, 1170, "ENABLE"),
            segment(1170, 1200, "PROBABLY"),
            segment(1200, 1350, "OFF"),
            segment(1350, 1380, "PROBABLY"),
            segment(1380, 1440, "ENABLE"),
        ]),
        block("5.1", [
            segment(780, 990, "PROBABLY"),
            segment(990, 1140, "OFF"),
            segment(1140, 1170, "PROBABLY"),
            segment(1170, 1440, "ENABLE"),
        ]),
    ];
    const { compact, detailed } = compare(blocks);

    expect(compact).toHaveLength(1);
    const compactLength = compact.reduce(
        (sum, part) => sum + part.visibleLength,
        0,
    );

    expect(compactLength).toBeLessThan(
        detailed.reduce((sum, part) => sum + part.visibleLength, 0),
    );
    expect(compact[0].text.match(/\d\d:\d\d–\d\d:\d\d/g)).toHaveLength(15);
    expect(compact[0].text.match(/Электроснабжение возможно/g)).toHaveLength(1);
    expect(compact[0].text).toContain("🟢 свет");
    expect(compact[0].text).toContain("🔴 план");
    expect(compact[0].text).toContain(
        "\n\n🟢 Есть свет\n🟠 Электроснабжение возможно\n🔴 Плановое отключение\n",
    );
});
test("single queue preview", () => {
    const { compact } = compare([
        block("2.1", [
            segment(780, 960, "ENABLE"),
            segment(960, 1080, "SURE_OFF"),
            segment(1080, 1440, "ENABLE"),
        ]),
    ]);

    expect(compact[0].text).toContain("⛔ доп.");
    expect(compact[0].text).toContain("Дополнительное отключение");
});
test("green schedule preview", () => {
    const { compact } = compare([block("2.1", [segment(780, 1440, "ENABLE")])]);

    expect(compact[0].text).toContain("13:00–24:00  🟢 свет");
});
test("empty remaining schedule preview", () => {
    const { compact } = compare([block("2.1", [])]);

    expect(compact[0].text).toContain("Нет запланированных отключений");
});

test("time alignment preview preserves narrow and wide digits", () => {
    const { compact, detailed } = compare([
        block("2.1", [
            segment(0, 30, "ENABLE"),
            segment(660, 690, "PROBABLY"),
            segment(780, 960, "OFF"),
            segment(1170, 1440, "SURE_OFF"),
        ]),
    ]);

    for (const parts of [compact, detailed]) {
        const ranges = parts[0].text.match(/\d\d:\d\d–\d\d:\d\d/g);

        expect(ranges).toEqual([
            "00:00–00:30",
            "11:00–11:30",
            "13:00–16:00",
            "19:30–24:00",
        ]);
    }
});
test("legend participates in the size budget for a long semantic line", () => {
    const lines = [
        {
            text: "Подробно",
            compactText: "🟠".repeat(500),
            statuses: ["PROBABLY"],
        },
    ];
    const parts = buildTelegramMessages("График", [{ code: "2.1", lines }], {
        limit: 180,
    });

    expect(parts.length).toBeGreaterThan(1);
    expect(
        parts.every(
            (part) =>
                part.visibleLength <= 180 &&
                part.text.includes("Электроснабжение возможно"),
        ),
    ).toBe(true);
});
