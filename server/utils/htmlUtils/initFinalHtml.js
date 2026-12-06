import { getDayInfo } from "../getDayInfo.js";

export function initFinalHtml(tableHtml, dayInfo = getDayInfo()) {
    const { day, modifiedDate, modifiedMonth, year } = dayInfo;

    return `
        <html lang="ua">
          <head>
            <title>Расписание</title>
            <link rel="stylesheet" href="/main.css"/>
          </head>
          <body style="background: #242424; display: flex; width: 100%; height: 100%; flex-direction: column">
            <h1 id="schedule-heading" style="color: white; text-align: center; display: inline-flex; justify-content: center; align-items: center; border: 2px solid white; padding: .3rem; border-radius: .5rem;">Статус отключений на ${day} ${modifiedDate}.${modifiedMonth}.${year}</h1>
            <p id="schedule-status" role="status" aria-live="polite" style="color: white; text-align: center" hidden></p>
            ${tableHtml}
            <script src="/main.js"></script>
          </body>
        </html>
    `;
}
