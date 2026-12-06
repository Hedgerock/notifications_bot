/** Only an explicit Bot API rejection proves that this attempt was not delivered. */
export function classifyTelegramError(error) {
    const body = error?.response?.body;

    if (error?.code !== "ETELEGRAM" || body?.ok !== false) {
        return {
            status: "unknown",
            category: "transport",
            errorCode: null,
            retryAfterSeconds: null,
        };
    }

    const errorCode = Number.isInteger(body.error_code)
        ? body.error_code
        : null;
    const description =
        typeof body.description === "string"
            ? body.description.toLowerCase()
            : "";
    let category = "telegram_rejection";

    if (errorCode === 429) {
        category = "rate_limit";
    } else if (errorCode === 401) {
        category = "unauthorized";
    } else if (
        errorCode === 403 ||
        (errorCode === 400 &&
            /chat not found|user is deactivated/.test(description))
    ) {
        category = "recipient_unavailable";
    } else if (
        errorCode === 400 &&
        /message is too long|message text is empty|can't parse entities|cannot parse entities/.test(
            description,
        )
    ) {
        category = "invalid_message";
    } else if (errorCode === 400) {
        category = "invalid_request";
    } else if (errorCode >= 500 && errorCode < 600) {
        category = "temporary";
    }

    const retryAfter = body.parameters?.retry_after;

    return {
        status: "rejected",
        category,
        errorCode,
        retryAfterSeconds:
            category === "rate_limit" &&
            Number.isSafeInteger(retryAfter) &&
            retryAfter > 0
                ? retryAfter
                : null,
    };
}

export function deliveryReport(recipientId, parts) {
    const sentParts = parts.filter((part) => part.status === "sent").length;
    const status =
        !parts.length || parts.every((part) => part.status === "skipped")
            ? "skipped"
            : parts.some((part) => part.status === "unknown")
              ? "unknown"
              : sentParts === parts.length
                ? "sent"
                : sentParts
                  ? "partial"
                  : "rejected";

    return {
        recipientId: String(recipientId),
        status,
        sentParts,
        totalParts: parts.length,
        parts,
    };
}

export function isRateLimited(report) {
    return (
        report.reason === "rate_limit" ||
        report.parts.some((part) => part.failure?.category === "rate_limit")
    );
}

export function skippedDelivery(recipientId, reason) {
    return { ...deliveryReport(recipientId, []), reason };
}

/** Plain text only: Telegram descriptions, request URLs and exception messages stay out of notices. */
export function deliveryDescription(report) {
    if (report.status === "sent") {
        return `доставлено ${report.sentParts}/${report.totalParts}`;
    }

    if (report.status === "preparation_failed") {
        return "график не подготовлен";
    }

    if (report.status === "skipped") {
        return report.reason === "rate_limit"
            ? "не отправлено: ограничение Telegram"
            : "не отправлено";
    }

    const counts = `подтверждено ${report.sentParts}/${report.totalParts}`;

    if (report.status === "unknown") {
        return `${counts}; доставка части сообщений неизвестна`;
    }

    const category = report.parts.find((part) => part.failure)?.failure
        .category;
    const reason =
        {
            rate_limit: "ограничение Telegram",
            recipient_unavailable: "чат недоступен",
            unauthorized: "ошибка доступа бота",
            invalid_message: "ошибка формата сообщения",
            invalid_request: "запрос отклонён",
            temporary: "временный отказ Telegram",
        }[category] ?? "отправка отклонена";

    return `${counts}; ${reason}`;
}
