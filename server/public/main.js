import {
    createQueueSelection,
    formatFetchedAt,
    readQueueSelection,
    saveQueueSelection,
} from "./scheduleState.js";
import { createScheduleTableUpdater } from "./scheduleTableUpdate.js";

const $ = (id) => document.getElementById(id);
const selection = createQueueSelection(readQueueSelection());
const viewport = $("table-scroll");
const updateTable = createScheduleTableUpdater(viewport);
let available = document.body.dataset.available !== "false";
let remembered = { top: 0, left: 0 };

function scrollPosition() {
    return viewport.hidden
        ? remembered
        : { top: viewport.scrollTop, left: viewport.scrollLeft };
}

function updateScrollHint() {
    $("scroll-hint").hidden =
        viewport.hidden || viewport.scrollWidth <= viewport.clientWidth + 1;
}

function applySelection(position = scrollPosition()) {
    remembered = position;

    const table = viewport.querySelector("table");
    const count = selection.count();
    const total = selection.codes().length;

    table?.style.setProperty("--visible-queues", count);

    for (const cell of viewport.querySelectorAll("[data-queue-code]")) {
        const hidden = !selection.has(cell.dataset.queueCode);

        if (cell.hidden !== hidden) {
            cell.hidden = hidden;
        }
    }

    for (const input of $("queue-options").querySelectorAll("input")) {
        input.checked = selection.has(input.value);
    }

    const hasRows = Number(table?.dataset.rowCount ?? 0) > 0;

    $("queue-count").textContent = `${count} из ${total}`;
    $("empty-selection").hidden = !available || count > 0 || total === 0;
    $("empty-schedule").hidden =
        !available || (total > 0 && !count) || (hasRows && total > 0);
    viewport.hidden = !available || !count || !hasRows;

    if (!viewport.hidden) {
        viewport.scrollTop = remembered.top;
        viewport.scrollLeft = remembered.left;
    }

    $("go-current").disabled =
        viewport.hidden || !viewport.querySelector("#row-selected");
    $("select-all").disabled = !total;
    $("clear-all").disabled = !total;
    updateScrollHint();
}

function refreshQueues(position) {
    const table = viewport.querySelector("table");
    const codes = table
        ? [...table.querySelectorAll("thead [data-queue-code]")].map(
              (cell) => cell.dataset.queueCode,
          )
        : selection.codes();
    const renderedCodes = [...$("queue-options").querySelectorAll("input")].map(
        (input) => input.value,
    );
    const changed = JSON.stringify(codes) !== JSON.stringify(renderedCodes);

    if (available && table) {
        selection.reconcile(codes);
        saveQueueSelection(selection);
    }

    if (changed) {
        const focusedCode =
            document.activeElement instanceof HTMLInputElement &&
            $("queue-options").contains(document.activeElement)
                ? document.activeElement.value
                : null;
        const fragment = document.createDocumentFragment();

        for (const code of codes) {
            const label = document.createElement("label");
            const input = document.createElement("input");
            const text = document.createElement("span");

            label.className = "queue-option";
            input.type = "checkbox";
            input.value = code;
            input.checked = selection.has(code);
            text.textContent = code;
            label.append(input, text);
            fragment.append(label);
        }

        $("queue-options").replaceChildren(fragment);

        if (focusedCode !== null) {
            [...$("queue-options").querySelectorAll("input")]
                .find((input) => input.value === focusedCode)
                ?.focus({ preventScroll: true });
        }
    }

    applySelection(position);
}

function showUnavailable(message) {
    available = false;
    $("schedule-status").textContent = message;
    $("schedule-status").hidden = false;
    $("connection-status").textContent = "График недоступен";
    document.body.dataset.available = "false";
    applySelection();
}

function updatePage(data) {
    if (data.available === false) {
        showUnavailable(
            data.message || "Актуальный график временно недоступен.",
        );

        return;
    }

    if (typeof data.html !== "string") {
        throw new TypeError("Обновление не содержит график");
    }

    const position = scrollPosition();
    const changed = updateTable(data.html);
    const recovering = !available;

    available = true;
    document.body.dataset.available = "true";

    if (changed || recovering) {
        refreshQueues(position);
    }

    if (typeof data.heading === "string") {
        $("schedule-heading").textContent = data.heading;
    }

    $("schedule-updated").textContent = formatFetchedAt(data.fetchedAt);
    $("schedule-updated").dateTime =
        typeof data.fetchedAt === "string" ? data.fetchedAt : "";
    $("schedule-status").hidden = true;
    $("connection-status").textContent = "Обновления подключены";
}

$("queue-options").addEventListener("change", (event) => {
    if (
        event.target instanceof HTMLInputElement &&
        event.target.type === "checkbox"
    ) {
        selection.set(event.target.value, event.target.checked);
        saveQueueSelection(selection);
        applySelection();
    }
});

for (const id of ["select-all", "restore-all"]) {
    $(id).addEventListener("click", () => {
        selection.all(true);
        saveQueueSelection(selection);
        applySelection();
    });
}

$("clear-all").addEventListener("click", () => {
    selection.all(false);
    saveQueueSelection(selection);
    applySelection();
});
$("go-current").addEventListener("click", () => {
    const row = viewport.querySelector("#row-selected");

    if (row) {
        const header = viewport.querySelector("thead");

        viewport.scrollTop +=
            row.getBoundingClientRect().top -
            viewport.getBoundingClientRect().top -
            (header?.getBoundingClientRect().height ?? 0) -
            12;
    }
});

const queueFilter = $("queue-filter");
const filterOpenKey = "notifications.schedule.filterOpen";

try {
    queueFilter.open = localStorage.getItem(filterOpenKey) !== "false";
} catch {
    queueFilter.open = true;
}

queueFilter.addEventListener("toggle", () => {
    try {
        localStorage.setItem(filterOpenKey, String(queueFilter.open));
    } catch {
        // Opening and closing still work without persistent storage.
    }
});

refreshQueues();
window.addEventListener("resize", updateScrollHint);
const stream = new EventSource("/events");
let pendingFrame = 0;
let pendingData;

function cancelPendingUpdate() {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;
    pendingData = undefined;
}

function showInvalidUpdate() {
    cancelPendingUpdate();
    showUnavailable("Не удалось прочитать обновление. Ожидается новый график.");
}

stream.onmessage = (event) => {
    try {
        const data = JSON.parse(event.data);

        if (data.available === false) {
            cancelPendingUpdate();
            updatePage(data);

            return;
        }

        pendingData = data;

        if (!pendingFrame) {
            pendingFrame = requestAnimationFrame(() => {
                pendingFrame = 0;

                try {
                    updatePage(pendingData);
                } catch {
                    showInvalidUpdate();
                }
            });
        }
    } catch {
        showInvalidUpdate();
    }
};
stream.onerror = () => {
    cancelPendingUpdate();
    showUnavailable("Соединение потеряно. Ожидается обновление графика.");
};
