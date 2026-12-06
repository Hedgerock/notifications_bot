import { ScrapperWebsiteConstants } from "../constants/index.js";
import { statusNames } from "./scheduleComparison.js";
import { classifyTelegramError, deliveryReport } from "./telegramDelivery.js";

export const TELEGRAM_TEXT_LIMIT = 4096;

export function escapeHtml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function footer() {
    const text = "Источник: Николаевоблэнерго";

    try {
        const url = new URL(ScrapperWebsiteConstants.WEBSITE_URL);

        if (!["https:", "http:"].includes(url.protocol)) {
            throw new Error("Unsupported URL");
        }

        return { text, html: `<a href="${escapeHtml(url.href)}">${text}</a>` };
    } catch {
        return { text, html: text };
    }
}

/** Compact labels preserve text meaning; each part carries its own legend. */
export function buildTelegramMessages(
    title,
    blocks,
    { limit = TELEGRAM_TEXT_LIMIT, maxQueues = 3, style = "compact" } = {},
) {
    if (
        !Number.isInteger(limit) ||
        limit < 64 ||
        !Number.isInteger(maxQueues) ||
        maxQueues < 1 ||
        maxQueues > 3
    ) {
        throw new RangeError("Invalid message limits");
    }

    if (!["compact", "detailed"].includes(style)) {
        throw new TypeError("Invalid message style");
    }

    const source = footer();
    const render = (entries) => {
        const heading = (entry) =>
            `Очередь ${entry.code}${entry.continued ? " (продолжение)" : ""}`;
        const used = new Set(
            entries.flatMap((entry) =>
                entry.lines.flatMap((line) => line.statuses ?? []),
            ),
        );
        const legend =
            style === "compact"
                ? Object.keys(statusNames)
                      .filter((status) => used.has(status))
                      .map((status) => statusNames[status])
                      .join("\n")
                : "";
        const body = entries
            .map(
                (entry) =>
                    `<b>${escapeHtml(heading(entry))}</b>\n` +
                    entry.lines
                        .map((line) =>
                            line.emphasis
                                ? `<b>${escapeHtml(line.text)}</b>`
                                : escapeHtml(line.text),
                        )
                        .join("\n"),
            )
            .join("\n\n");
        const plainBody = entries
            .map(
                (entry) =>
                    heading(entry) +
                    "\n" +
                    entry.lines.map((line) => line.text).join("\n"),
            )
            .join("\n\n");
        const plain = `${title}\n\n${plainBody}\n\n${legend ? legend + "\n" : ""}${source.text}`;

        return {
            text: `<b>${escapeHtml(title)}</b>\n\n${body}\n\n${legend ? escapeHtml(legend) + "\n" : ""}${source.html}`,
            visibleLength: plain.length,
            queueCodes: entries.map((entry) => entry.code),
        };
    };
    const parts = [];
    let entries = [];
    const flush = () => {
        if (entries.length) {
            parts.push(render(entries));
        }

        entries = [];
    };

    for (const block of blocks) {
        let continued = false;
        let lines = block.lines.filter(
            (line) => style !== "compact" || !line.hideInCompact,
        );

        if (!lines.length) {
            lines = [{ text: "Нет запланированных отключений" }];
        }

        for (const line of lines) {
            const text =
                style === "compact"
                    ? (line.compactText ?? line.text)
                    : line.text;
            const statuses = style === "compact" ? (line.statuses ?? []) : [];
            const capacity =
                limit -
                render([
                    {
                        code: block.code,
                        continued: true,
                        lines: [{ text: "", statuses }],
                    },
                ]).visibleLength;

            if (capacity < 2) {
                throw new RangeError("Header exceeds Telegram message limit");
            }

            const chunks = [];
            let chunk = "";

            for (const char of String(text)) {
                if (chunk.length + char.length > capacity) {
                    chunks.push(chunk);
                    chunk = "";
                }

                chunk += char;
            }

            chunks.push(chunk);

            for (const text of chunks) {
                const atom = { text, statuses, emphasis: line.emphasis };
                let candidate = entries.map((entry) => ({
                    ...entry,
                    lines: [...entry.lines],
                }));

                if (candidate.at(-1)?.code === block.code) {
                    candidate.at(-1).lines.push(atom);
                } else {
                    candidate.push({
                        code: block.code,
                        continued,
                        lines: [atom],
                    });
                }

                if (
                    candidate.length > maxQueues ||
                    render(candidate).visibleLength > limit
                ) {
                    flush();
                    continued = parts.some((part) =>
                        part.queueCodes.includes(block.code),
                    );
                    candidate = [
                        { code: block.code, continued, lines: [atom] },
                    ];
                }

                if (render(candidate).visibleLength > limit) {
                    throw new RangeError("Message atom exceeds Telegram limit");
                }

                entries = candidate;
            }
        }
    }

    flush();

    return parts;
}

export async function sendTelegramMessages(bot, chatId, messages) {
    const parts = [];
    let stopped = false;

    for (const [index, message] of messages.entries()) {
        const part = { part: index + 1 };

        if (stopped) {
            parts.push({
                ...part,
                status: "skipped",
                reason: "previous_part_failed",
            });
            continue;
        }

        try {
            const sent = await bot.sendMessage(
                chatId,
                typeof message === "string" ? message : message.text,
                { parse_mode: "HTML" },
            );

            parts.push({
                ...part,
                status: "sent",
                messageId: sent?.message_id ?? null,
            });
        } catch (error) {
            const failure = classifyTelegramError(error);

            parts.push({ ...part, status: failure.status, failure });
            stopped = true;
        }
    }

    return deliveryReport(chatId, parts);
}
