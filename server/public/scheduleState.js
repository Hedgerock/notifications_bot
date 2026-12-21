export const QUEUE_SELECTION_KEY = "notifications.schedule.queues";

export function readQueueSelection() {
    try {
        return JSON.parse(localStorage.getItem(QUEUE_SELECTION_KEY));
    } catch {
        return null;
    }
}

export function saveQueueSelection(selection) {
    try {
        localStorage.setItem(
            QUEUE_SELECTION_KEY,
            JSON.stringify(selection.snapshot()),
        );
    } catch {
        // Selection still works when storage is disabled or full.
    }
}

function validSelection(value) {
    return (
        value?.schemaVersion === 1 &&
        Array.isArray(value.known) &&
        Array.isArray(value.selected) &&
        value.known.every(
            (code) => typeof code === "string" && code.length > 0,
        ) &&
        value.selected.every((code) => value.known.includes(code))
    );
}

export function createQueueSelection(saved) {
    let known = validSelection(saved) ? [...new Set(saved.known)] : [];
    let selected = new Set(validSelection(saved) ? saved.selected : []);

    return {
        reconcile(codes) {
            const next = [...new Set(codes)];
            const previous = new Set(known);

            selected = new Set(
                next.filter(
                    (code) => selected.has(code) || !previous.has(code),
                ),
            );
            known = next;
        },
        set(code, visible) {
            if (!known.includes(code)) {
                return;
            }

            if (visible) {
                selected.add(code);
            } else {
                selected.delete(code);
            }
        },
        all(visible) {
            selected = new Set(visible ? known : []);
        },
        has(code) {
            return selected.has(code);
        },
        codes() {
            return [...known];
        },
        count() {
            return selected.size;
        },
        snapshot() {
            return {
                schemaVersion: 1,
                known: [...known],
                selected: [...selected],
            };
        },
    };
}
export function formatFetchedAt(value) {
    const date = new Date(value);

    return typeof value === "string" && Number.isFinite(date.getTime())
        ? `Получен в ${new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Kyiv", hour: "2-digit", minute: "2-digit" }).format(date)}`
        : "Время получения не указано";
}
