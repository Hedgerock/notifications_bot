import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { scenarios } from "./scenarios.js";
import { runScenario, stopScenarioChildren } from "./runner.js";

const publicRoot = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "public",
);

export const devStandEnabled = (env) =>
    env.NODE_ENV === "development" && env.NOTIFICATIONS_DEV_STAND === "1";

export function createDevStandServer({
    env = process.env,
    run = runScenario,
} = {}) {
    if (!devStandEnabled(env)) {
        throw new Error(
            "Стенд включается только отдельной командой разработки.",
        );
    }

    const jobs = new Map();
    let busy = false;
    const json = (res, status, data) => {
        res.writeHead(status, {
            "Content-Type": "application/json; charset=utf-8",
        });
        res.end(JSON.stringify(data));
    };
    const server = http.createServer(async (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        );

        try {
            const host = new URL(`http://${req.headers.host}`);
            const port = String(server.address()?.port);

            if (
                !["127.0.0.1", "localhost"].includes(host.hostname) ||
                (host.port || "80") !== port
            ) {
                return json(res, 403, {
                    error: "Доступен только локальный адрес стенда.",
                });
            }

            const url = new URL(req.url, "http://127.0.0.1");

            if (req.method === "GET" && url.pathname === "/api/scenarios") {
                return json(res, 200, scenarios);
            }

            if (req.method === "GET" && url.pathname.startsWith("/api/runs/")) {
                const job = jobs.get(url.pathname.slice("/api/runs/".length));

                return json(
                    res,
                    job ? 200 : 404,
                    job ?? { error: "Прогон не найден." },
                );
            }

            if (req.method === "POST" && url.pathname === "/api/runs") {
                if (
                    !req.headers["content-type"]?.startsWith("application/json")
                ) {
                    return json(res, 415, { error: "Нужен JSON." });
                }

                if (req.headers.origin && req.headers.origin !== host.origin) {
                    return json(res, 403, {
                        error: "Другой Origin не допускается.",
                    });
                }

                if (busy) {
                    return json(res, 409, {
                        error: "Предыдущий прогон ещё выполняется.",
                    });
                }

                let body = "";

                for await (const chunk of req) {
                    body += chunk;

                    if (body.length > 2048) {
                        return json(res, 413, {
                            error: "Слишком большой запрос.",
                        });
                    }
                }

                let input;

                try {
                    input = JSON.parse(body);
                } catch {
                    return json(res, 400, { error: "Некорректный JSON." });
                }

                if (
                    !input ||
                    typeof input !== "object" ||
                    Array.isArray(input)
                ) {
                    return json(res, 400, {
                        error: "Ожидается объект сценария.",
                    });
                }

                const selected =
                    input.all === true
                        ? scenarios
                        : scenarios.filter(
                              (item) => item.id === input.scenarioId,
                          );

                if (!selected.length) {
                    return json(res, 400, {
                        error: "Выберите известный сценарий.",
                    });
                }

                if (busy) {
                    return json(res, 409, {
                        error: "Предыдущий прогон ещё выполняется.",
                    });
                }

                const job = {
                    id: randomUUID(),
                    status: "running",
                    total: selected.length,
                    results: [],
                    current: selected[0].title,
                };

                while (jobs.size >= 3) {
                    jobs.delete(jobs.keys().next().value);
                }

                jobs.set(job.id, job);
                busy = true;
                json(res, 202, job);
                void (async () => {
                    try {
                        for (const scenario of selected) {
                            job.current = scenario.title;

                            try {
                                job.results.push(await run(scenario));
                            } catch (error) {
                                job.results.push({
                                    id: scenario.id,
                                    title: scenario.title,
                                    passed: false,
                                    diagnostic: error.message,
                                    snapshots: [],
                                    assertions: [],
                                });
                            }
                        }

                        job.status = "complete";
                    } finally {
                        busy = false;
                        job.current = "";
                    }
                })();

                return;
            }

            const assets = {
                "/": ["index.html", "text/html"],
                "/app.js": ["app.js", "text/javascript"],
                "/theme.js": ["theme.js", "text/javascript"],
                "/style.css": ["style.css", "text/css"],
            };
            const asset = assets[url.pathname];

            if (req.method !== "GET" || !asset) {
                return json(res, 404, { error: "Не найдено." });
            }

            res.writeHead(200, {
                "Content-Type": `${asset[1]}; charset=utf-8`,
            });
            res.end(await readFile(path.join(publicRoot, asset[0])));
        } catch (error) {
            if (!res.headersSent) {
                json(res, 500, { error: error.message });
            } else {
                res.end();
            }
        }
    });

    return server;
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
    const server = createDevStandServer();
    const port = Number(process.env.NOTIFICATIONS_STAND_PORT ?? 3001);

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new RangeError("Некорректный порт стенда.");
    }

    server.listen(port, "127.0.0.1", () =>
        console.log(`Стенд: http://127.0.0.1:${port}`),
    );

    for (const signal of ["SIGINT", "SIGTERM"]) {
        process.on(signal, () => {
            stopScenarioChildren();
            server.close(() => process.exit(0));
        });
    }
}
