import { expect, jest, test } from "@jest/globals";

import {
    buildTelegramMessages,
    sendTelegramMessages,
} from "../../../utils/telegramMessages.js";

function plain(html) {
    return html
        .replace(/<[^>]*>/g, "")
        .replace(/&quot;/g, '"')
        .replace(/&gt;/g, ">")
        .replace(/&lt;/g, "<")
        .replace(/&amp;/g, "&");
}
const block = (code, lines = 3) => ({
    code,
    lines: Array.from({ length: lines }, (_, i) => ({
        text: `${String(i).padStart(3, "0")} 🟠 строка ${code}`,
    })),
});

test("twelve small queues produce four messages of three queues", () => {
    const parts = buildTelegramMessages(
        "График",
        Array.from({ length: 12 }, (_, i) => block(`${i + 1}.1`)),
    );

    expect(parts).toHaveLength(4);
    expect(parts.every((p) => p.queueCodes.length === 3)).toBe(true);
    expect(parts.map((p) => p.queueCodes).flat()).toHaveLength(12);
    expect(parts.some((p) => p.text.includes("(продолжение)"))).toBe(false);
});
test("realistic twelve queues of 48 slots stay bounded without losing slots", () => {
    const parts = buildTelegramMessages(
        "График",
        Array.from({ length: 12 }, (_, i) => block(`${i + 1}.1`, 48)),
    );

    expect(
        parts.every(
            (p) =>
                plain(p.text).length <= 4096 &&
                p.visibleLength === plain(p.text).length &&
                p.queueCodes.length <= 3,
        ),
    ).toBe(true);

    for (let q = 1; q <= 12; q++) {
        for (let i = 0; i < 48; i++) {
            expect(parts.map((p) => plain(p.text)).join("\n")).toContain(
                `${String(i).padStart(3, "0")} 🟠 строка ${q}.1`,
            );
        }
    }
});
test("a single oversized queue is split with valid closed tags", () => {
    const parts = buildTelegramMessages("График", [block("2.1", 200)], {
        limit: 256,
    });

    expect(parts.length).toBeGreaterThan(1);
    expect(
        parts.every(
            (p) =>
                p.visibleLength <= 256 &&
                (p.text.match(/<b>/g) || []).length ===
                    (p.text.match(/<\/b>/g) || []).length,
        ),
    ).toBe(true);
    expect(parts[1].text).toContain("продолжение");
});
test("HTML metacharacters are escaped and astral Unicode never splits a surrogate pair", () => {
    const text = "🟠".repeat(300) + '<&>"';
    const parts = buildTelegramMessages(
        "A < B",
        [{ code: "2.1", lines: [{ text, emphasis: true }] }],
        { limit: 160 },
    );

    for (const p of parts) {
        expect(p.visibleLength).toBeLessThanOrEqual(160);
        expect(p.text).not.toMatch(
            /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])/,
        );
    }

    expect(parts.map((p) => p.text).join("")).toContain("&lt;&amp;&gt;&quot;");
});
test("length uses parsed text, not escaped HTML length", () => {
    const parts = buildTelegramMessages(
        "График",
        [{ code: "2.1", lines: [{ text: "&".repeat(80) }] }],
        { limit: 160 },
    );

    expect(parts).toHaveLength(1);
    expect(parts[0].text.length).toBeGreaterThan(160);
    expect(parts[0].visibleLength).toBeLessThanOrEqual(160);
});
test("sender awaits parts in order with HTML mode and stops after a failure", async () => {
    const error = new Error("Telegram unavailable"),
        bot = {
            sendMessage: jest
                .fn()
                .mockResolvedValueOnce({})
                .mockRejectedValueOnce(error),
        };
    const report = await sendTelegramMessages(bot, "42", [
        "one",
        "two",
        "three",
    ]);

    expect(report).toMatchObject({
        recipientId: "42",
        status: "unknown",
        sentParts: 1,
        totalParts: 3,
    });
    expect(report.parts.map((p) => p.status)).toEqual([
        "sent",
        "unknown",
        "skipped",
    ]);
    expect(bot.sendMessage.mock.calls).toEqual([
        ["42", "one", { parse_mode: "HTML" }],
        ["42", "two", { parse_mode: "HTML" }],
    ]);
});
