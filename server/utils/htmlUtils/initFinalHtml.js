import {
    LightStatus,
    ScrapperWebsiteConstants,
} from "../../constants/index.js";
import { getDayInfo } from "../getDayInfo.js";
import {
    escapeScheduleHtml,
    fetchedAtLabel,
    scheduleStatusLabels,
} from "./schedulePresentation.js";

function sourceLink() {
    try {
        const url = new URL(ScrapperWebsiteConstants.WEBSITE_URL);

        if (["http:", "https:"].includes(url.protocol)) {
            return `<a href="${escapeScheduleHtml(url.href)}" target="_blank" rel="noopener noreferrer">Николаевоблэнерго ↗</a>`;
        }
    } catch {
        // An unavailable source still has a readable label.
    }

    return "Николаевоблэнерго";
}

export function initFinalHtml(
    tableHtml,
    dayInfo = getDayInfo(),
    metadata = {},
) {
    const available = metadata.available !== false;
    const heading =
        metadata.heading ??
        (available
            ? `${dayInfo.day} ${dayInfo.modifiedDate}.${dayInfo.modifiedMonth}.${dayInfo.year}`
            : "График временно недоступен");
    const legend = Object.entries(LightStatus)
        .map(
            ([code, status]) =>
                `<li style="--status-color: ${status.color}"><span class="status-dot" aria-hidden="true"></span>${escapeScheduleHtml(scheduleStatusLabels[code].label)}</li>`,
        )
        .join("");

    return `<!doctype html>
<html lang="ru">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>График отключений</title>
    <script src="/theme.js"></script>
    <link rel="stylesheet" href="/main.css">
</head>
<body class="schedule-page" data-available="${available}">
    <header class="page-header">
        <div class="brand">
            <span class="brand-mark" aria-hidden="true">ϟ</span>
            <div>
                <p class="eyebrow">НИКОЛАЕВ · ОПУБЛИКОВАННЫЙ ГРАФИК</p>
                <h1>График отключений</h1>
            </div>
        </div>
        <div class="header-meta">
            <p id="schedule-heading">${escapeScheduleHtml(heading)}</p>
            <p class="muted">
                Киевское время <span aria-hidden="true">·</span>
                <time id="schedule-updated"
                    datetime="${escapeScheduleHtml(metadata.fetchedAt ?? "")}">${escapeScheduleHtml(fetchedAtLabel(metadata.fetchedAt))}</time>
            </p>
        </div>
        <label class="theme-control">
            <span class="sr-only">Тема оформления</span>
            <select id="page-theme">
                <option value="system">Как в системе</option>
                <option value="light">Светлая</option>
                <option value="dark">Тёмная</option>
            </select>
        </label>
    </header>
    <main class="schedule-main" id="main-content">
        <section class="schedule-workspace" aria-label="График по очередям">
            <div class="schedule-controls" tabindex="0"
                aria-label="Выбор очередей и навигация">
                <div class="workspace-heading">
                    <div>
                        <p class="eyebrow">ОЧЕРЕДИ И ИНТЕРВАЛЫ</p>
                        <h2>График на день</h2>
                    </div>
                    <button type="button" id="go-current">
                        К текущему времени <span aria-hidden="true">↓</span>
                    </button>
                </div>
                <details class="queue-filter" id="queue-filter" open>
                    <summary>
                        Показать очереди
                        <span id="queue-count" class="count-badge">Все</span>
                    </summary>
                    <div class="filter-content">
                        <div id="queue-options" class="queue-options"
                            role="group" aria-label="Отображаемые очереди"></div>
                        <div class="filter-actions">
                            <button type="button" id="select-all">Выбрать все</button>
                            <button type="button" id="clear-all">Снять выбор</button>
                        </div>
                    </div>
                </details>
                <p class="scroll-hint" id="scroll-hint" hidden>
                    ← → Листайте таблицу по горизонтали,
                    чтобы увидеть остальные очереди.
                </p>
            </div>
            <p id="schedule-status" class="page-status"
                role="status" aria-live="polite"${available ? " hidden" : ""}>${available ? "" : "Актуальный график временно недоступен. Ожидается обновление."}</p>
            <div class="table-scroll" id="table-scroll" tabindex="0"
                aria-label="Таблица графика. Прокрутка по времени и очередям."
                ${available ? "" : "hidden"}>${tableHtml}</div>
            <div id="empty-selection" class="empty-state" hidden>
                <span class="empty-symbol" aria-hidden="true">⊞</span>
                <h3>Ни одна очередь не выбрана</h3>
                <p>Отметьте нужные очереди или верните все сразу.</p>
                <button type="button" id="restore-all">Показать все очереди</button>
            </div>
            <p id="empty-schedule" class="empty-state" hidden>
                Нет доступных интервалов для этого графика.
            </p>
        </section>
    </main>
    <footer class="page-footer">
        <ul class="status-legend" aria-label="Обозначения статусов">${legend}</ul>
        <div class="footer-meta">
            <span id="connection-status" role="status" aria-live="polite">Подключение к обновлениям…</span>
            <span>Источник: ${sourceLink()}</span>
        </div>
    </footer>
    <script type="module" src="/main.js"></script>
</body>
</html>`;
}
