const $ = (id) => document.getElementById(id);
let scenarios = [],
    selected = "mobile",
    running = false,
    currentJob = null;
const results = new Map();
const describeError = (error) => error?.message ?? String(error);

async function api(url, options) {
    const response = await fetch(url, options);
    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.error ?? `HTTP ${response.status}`);
    }

    return result;
}

function renderCatalog() {
    const filter = $("search").value.toLowerCase();
    const root = $("scenarioList");

    root.replaceChildren();
    let category;

    for (const scenario of scenarios.filter((item) =>
        `${item.title} ${item.description}`.toLowerCase().includes(filter),
    )) {
        if (category !== scenario.category) {
            const heading = document.createElement("h4");

            heading.textContent = scenario.category;
            root.append(heading);
            category = scenario.category;
        }

        const button = document.createElement("button");

        button.className = `case${scenario.id === selected ? " active" : ""}`;
        button.setAttribute("aria-pressed", String(scenario.id === selected));
        const state = results.get(scenario.id);
        const dot = document.createElement("span");

        dot.className = `dot ${state ? (state.passed ? "pass" : "fail") : ""}`;
        dot.textContent = state ? (state.passed ? "✓" : "×") : "○";
        const label = document.createElement("span");

        label.textContent = scenario.title;
        button.append(dot, label);
        button.addEventListener("click", () => select(scenario.id));
        root.append(button);
    }
}

function select(id) {
    selected = id;
    const scenario = scenarios.find((item) => item.id === id);

    $("category").textContent = scenario.category.toUpperCase();
    $("scenarioTitle").textContent = scenario.title;
    $("scenarioDescription").textContent = scenario.description;
    renderCatalog();
    renderResult(results.get(id));
}

// Only the formatting supported by these message previews is admitted.
function safeMessage(html) {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const fragment = document.createDocumentFragment();

    function copy(node, parent) {
        if (node.nodeType === Node.TEXT_NODE) {
            parent.append(document.createTextNode(node.textContent));

            return;
        }

        if (node.nodeType !== Node.ELEMENT_NODE) {
            return;
        }

        if (["B", "STRONG", "CODE", "PRE", "BR"].includes(node.tagName)) {
            const element = document.createElement(node.tagName.toLowerCase());

            parent.append(element);

            for (const child of node.childNodes) {
                copy(child, element);
            }

            return;
        }

        if (node.tagName === "A") {
            const anchor = document.createElement("a");

            try {
                const url = new URL(node.getAttribute("href"));

                if (["http:", "https:"].includes(url.protocol)) {
                    anchor.href = url.href;
                }
            } catch {}

            anchor.target = "_blank";
            anchor.rel = "noopener noreferrer";
            parent.append(anchor);

            for (const child of node.childNodes) {
                copy(child, anchor);
            }

            return;
        }

        for (const child of node.childNodes) {
            copy(child, parent);
        }
    }

    for (const child of parsed.body.childNodes) {
        copy(child, fragment);
    }

    return fragment;
}

function plainLength(message) {
    return message.html
        ? new DOMParser().parseFromString(message.text, "text/html").body
              .textContent.length
        : message.text.length;
}

function renderResult(result) {
    const area = $("messages");

    area.replaceChildren();
    const snapshots = result?.snapshots ?? [];
    const variants = snapshots.find((snapshot) => snapshot.variants)?.variants;

    $("messageStyle").disabled = !variants;
    let messages = variants?.[$("messageStyle").value];

    if (!messages) {
        messages = snapshots.flatMap((snapshot) =>
            snapshot.messages.length
                ? snapshot.messages
                : (snapshot.pending ?? []),
        );
    }

    const onlyPreview = Boolean(variants);

    for (const [index, message] of messages.entries()) {
        const bubble = document.createElement("div");

        bubble.className = `bubble${message.succeeded === false ? " failed" : ""}`;

        if (message.html) {
            bubble.append(safeMessage(message.text));
        } else {
            bubble.textContent = message.text;
        }

        const meta = document.createElement("span");

        meta.className = "bubble-meta";
        meta.textContent = `${index + 1} · ${onlyPreview ? "превью формата" : message.pending ? "ожидает отправки" : message.succeeded ? "имитация: успех" : "имитация: отказ"}`;
        bubble.append(meta);
        area.append(bubble);
    }

    if (!messages.length) {
        const empty = document.createElement("p");

        empty.className = "empty";
        empty.textContent = result
            ? "Новых сообщений нет. Для этого сценария проверьте результат и состояния справа."
            : "Запустите сценарий, чтобы увидеть результат.";
        area.append(empty);
    }

    $("messageCount").textContent = result ? messages.length : "—";
    $("maxLength").textContent = messages.length
        ? Math.max(...messages.map(plainLength))
        : "—";

    if (variants) {
        const before = variants.detailed.reduce(
            (sum, message) => sum + plainLength(message),
            0,
        );
        const after = variants.compact.reduce(
            (sum, message) => sum + plainLength(message),
            0,
        );

        $("comparison").textContent = before
            ? `${Math.round((after / before - 1) * 100)}%`
            : "—";
    } else {
        $("comparison").textContent = "—";
    }

    const checks = $("checks");

    checks.replaceChildren();

    if (result) {
        const status = document.createElement("div");

        status.className = `check${result.passed ? "" : " failed"}`;
        const heading = document.createElement("strong");

        heading.textContent = result.passed
            ? "✓ Сценарий пройден"
            : "× Сценарий не пройден";
        const text = document.createElement("span");

        text.textContent = `Выполнено тестов: ${result.assertions.length}. Смоделировано отказов отправки: ${messages.filter((message) => message.succeeded === false).length}.`;
        status.append(heading, text);
        checks.append(status);
    } else {
        checks.textContent = "Сценарий ещё не запускался.";
    }

    $("states").textContent = JSON.stringify(
        snapshots.map((snapshot) => ({
            name: snapshot.name,
            clock: snapshot.clock,
            writes: snapshot.writes,
            pending: snapshot.pending,
            delivery: snapshot.delivery,
        })),
        null,
        2,
    );
    $("diagnostic").textContent =
        result?.diagnostic ||
        result?.assertions
            .flatMap((assertion) => assertion.failures ?? [])
            .join("\n") ||
        "Ошибок выполнения нет";
}

function setRunning(value) {
    running = value;
    $("runOne").disabled = value;
    $("runAll").disabled = value;
    $("export").disabled = !currentJob;
}

async function start(all = false) {
    if (running) {
        return;
    }

    setRunning(true);
    $("progressArea").className = "progress-area";

    try {
        currentJob = await api("/api/runs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
                all ? { all: true } : { scenarioId: selected },
            ),
        });

        for (;;) {
            currentJob = await api(`/api/runs/${currentJob.id}`);

            for (const result of currentJob.results) {
                results.set(result.id, result);
            }

            $("progress").max = currentJob.total;
            $("progress").value = currentJob.results.length;
            $("runStatus").textContent =
                currentJob.status === "complete"
                    ? `Прогон завершён. Пройдено сценариев: ${currentJob.results.filter((result) => result.passed).length} из ${currentJob.total}.`
                    : `${currentJob.results.length}/${currentJob.total} · ${currentJob.current}`;
            renderCatalog();
            renderResult(results.get(selected));
            renderRunResults();

            if (currentJob.status === "complete") {
                break;
            }

            await new Promise((resolve) => setTimeout(resolve, 600));
        }

        $("progressArea").classList.add(
            currentJob.results.every((result) => result.passed)
                ? "success"
                : "error",
        );
    } catch (error) {
        $("runStatus").textContent = describeError(error);
        $("progressArea").classList.add("error");
    } finally {
        setRunning(false);
    }
}

function renderRunResults() {
    const root = $("runResults");

    root.replaceChildren();

    if (!currentJob || currentJob.total === 1) {
        return;
    }

    for (const result of currentJob.results) {
        const button = document.createElement("button");

        button.className = `result-link${result.passed ? "" : " fail"}`;
        button.textContent = `${result.passed ? "✓" : "×"} ${result.title}`;
        button.addEventListener("click", () => select(result.id));
        root.append(button);
    }
}

$("runOne").addEventListener("click", () => start());
$("runAll").addEventListener("click", () => start(true));
$("search").addEventListener("input", renderCatalog);
$("messageStyle").addEventListener("change", () =>
    renderResult(results.get(selected)),
);
$("width").addEventListener("change", () => {
    $("device").className = `device w${$("width").value}`;
});
$("export").addEventListener("click", () => {
    const url = URL.createObjectURL(
        new Blob([JSON.stringify(currentJob, null, 2)], {
            type: "application/json",
        }),
    );
    const link = document.createElement("a");

    link.href = url;
    link.download = "notification-stand-report.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});
new ResizeObserver((entries) => {
    $("actualWidth").textContent =
        `${Math.round(entries[0].contentRect.width)} px`;
}).observe($("device"));

api("/api/scenarios")
    .then((items) => {
        scenarios = items;
        $("caseCount").textContent = items.length;

        if (window.innerWidth < 760) {
            $("catalog").open = false;
        }

        select(selected);
        setRunning(false);
        start();
    })
    .catch((error) => {
        $("runStatus").textContent = describeError(error);
        $("progressArea").classList.add("error");
    });
