window.onload = function () {
    const selected = document.getElementById("row-selected");

    if (selected) {
        selected.scrollIntoView({ behavior: "smooth", inline: "center" });
    }
};

function showUnavailable(message) {
    const table = document.querySelector("table");

    if (table) {
        table.hidden = true;
    }

    const status = document.getElementById("schedule-status");

    if (status) {
        status.textContent = message;
        status.hidden = false;
    }
}

const evtSource = new EventSource("/events");

evtSource.onmessage = (e) => {
    const data = JSON.parse(e.data);

    if (data.available === false) {
        showUnavailable(data.message);

        return;
    }

    if (typeof data.html !== "string") {
        return;
    }

    const table = document.querySelector("table");

    if (table) {
        table.outerHTML = data.html;
    }

    const currentTable = document.querySelector("table");

    if (currentTable) {
        currentTable.hidden = false;
    }

    const heading = document.getElementById("schedule-heading");

    if (heading && typeof data.heading === "string") {
        heading.textContent = data.heading;
    }

    const status = document.getElementById("schedule-status");

    if (status) {
        status.hidden = true;
    }
};

evtSource.onerror = () => {
    showUnavailable("Соединение потеряно. Ожидается обновление графика.");
};
