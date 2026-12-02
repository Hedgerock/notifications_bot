import {getDayInfo} from "../getDayInfo.js";

export function initFinalHtml(tableHtml) {
    const {day, modifiedDate, modifiedMonth, year} = getDayInfo();

    return `
        <html lang="ua">
          <head>
            <title>Расписание</title>
            <link rel="stylesheet" href="/main.css"/>
          </head>
          <body style="background: #242424; display: flex; width: 100%; height: 100%; flex-direction: column">
            <h1 style="color: white; text-align: center; display: inline-flex; justify-content: center; align-items: center; border: 2px solid white; padding: .3rem; border-radius: .5rem;">Статус отключений на ${day} ${modifiedDate}.${modifiedMonth}.${year}</h1>
            ${tableHtml}
            <script src="/main.js"></script>
          </body>
        </html>
    `
}