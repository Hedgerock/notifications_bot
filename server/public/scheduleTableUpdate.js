function describeTable(table) {
    return JSON.stringify([
        table.tHead?.outerHTML,
        table.caption?.outerHTML,
        [...table.tBodies[0].rows].map((row) =>
            [...row.cells].map((cell) => [
                cell.tagName,
                cell.dataset.queueCode ?? cell.textContent,
            ]),
        ),
    ]);
}

function rememberRows(table, previous = []) {
    return [...table.tBodies[0].rows].map((row, index) => {
        const html = row.outerHTML;

        if (previous[index]?.html === html) {
            return previous[index];
        }

        return { html, cells: [...row.cells].map((cell) => cell.outerHTML) };
    });
}

function updateAttributes(target, source, preservedAttributes = []) {
    for (const attribute of [...target.attributes]) {
        if (
            !preservedAttributes.includes(attribute.name) &&
            !source.hasAttribute(attribute.name)
        ) {
            target.removeAttribute(attribute.name);
        }
    }

    for (const { name, value } of source.attributes) {
        if (preservedAttributes.includes(name)) {
            continue;
        }

        if (target.getAttribute(name) !== value) {
            target.setAttribute(name, value);
        }
    }
}

/** Keeps unchanged table nodes, including the scroll container, in place. */
export function createScheduleTableUpdater(viewport) {
    let table = viewport.querySelector("table");
    let shape = table ? describeTable(table) : null;
    let rows = table ? rememberRows(table) : [];
    let lastHtml;

    return (html) => {
        if (html === lastHtml) {
            return false;
        }

        const template = document.createElement("template");

        template.innerHTML = html;
        const next = template.content.querySelector("table");

        if (!next?.tBodies[0]) {
            throw new TypeError("Обновление не содержит таблицу графика");
        }

        const nextShape = describeTable(next);
        const nextRows = rememberRows(next, shape === nextShape ? rows : []);
        let changed = false;

        if (!table || shape !== nextShape) {
            viewport.replaceChildren(next);
            table = next;
            changed = true;
        } else {
            const currentRows = [...table.tBodies[0].rows];

            for (const [index, incoming] of [
                ...next.tBodies[0].rows,
            ].entries()) {
                if (rows[index].html === nextRows[index].html) {
                    continue;
                }

                const current = currentRows[index];

                updateAttributes(current, incoming);

                for (const [column, cell] of [...incoming.cells].entries()) {
                    if (
                        rows[index].cells[column] ===
                        nextRows[index].cells[column]
                    ) {
                        continue;
                    }

                    const previous = current.cells[column];

                    cell.hidden = previous.hidden;
                    previous.replaceWith(cell);
                }

                changed = true;
            }

            // Inline table styles belong to the client-side queue filter.
            updateAttributes(table, next, ["style"]);
        }

        shape = nextShape;
        rows = nextRows;
        lastHtml = html;

        return changed;
    };
}
