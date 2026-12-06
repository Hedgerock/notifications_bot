import { appendFile } from "node:fs/promises";
import path from "node:path";

/** Opt-in fixture capture only; normal test runs create no report files. */
export async function recordDevScenario({
    name,
    send,
    redis,
    queued = [],
    variants,
    delivery,
}) {
    const directory = process.env.NOTIFICATIONS_STAND_REPORT;

    if (!directory || process.env.NODE_ENV !== "test") {
        return;
    }

    const results = send
        ? await Promise.allSettled(
              send.mock.results.map((result) => result.value),
          )
        : [];
    const messages = (send?.mock.calls ?? []).map(
        ([chatId, text, options], index) => ({
            chatId: String(chatId),
            text: String(text),
            html: options?.parse_mode === "HTML",
            succeeded: results[index]?.status === "fulfilled",
            error:
                results[index]?.status === "rejected"
                    ? String(
                          results[index].reason?.message ??
                              results[index].reason,
                      )
                    : null,
        }),
    );
    const pending = [];

    if (!messages.length && queued.length) {
        const { notificationBlock } =
            await import("../../utils/notificationUpdates.js");
        const { buildTelegramMessages } =
            await import("../../utils/telegramMessages.js");
        const unique = new Map(
            queued.map(([data, options]) => [options.jobId, data]),
        );

        for (const data of unique.values()) {
            const fields = data.currentFields;

            if (!fields.operations) {
                continue;
            }

            pending.push(
                ...buildTelegramMessages(
                    `Ожидает отправки · ${fields.schedule_date}`,
                    fields.operations.map(notificationBlock),
                ).map((part) => ({
                    text: part.text,
                    html: true,
                    pending: true,
                    succeeded: null,
                    chatId: String(fields.group_id ?? fields.user_id),
                })),
            );
        }
    }

    const writes = (redis?.set?.mock.calls ?? [])
        .slice(-24)
        .map(([key, value, options]) => {
            const text = String(value);

            return {
                key,
                value: text.slice(0, 12000),
                truncated: text.length > 12000,
                options,
            };
        });

    await appendFile(
        path.join(directory, "snapshots.jsonl"),
        JSON.stringify({
            name,
            clock: new Date().toISOString(),
            messages,
            pending,
            writes,
            variants,
            delivery,
        }) + "\n",
        "utf8",
    );
}
