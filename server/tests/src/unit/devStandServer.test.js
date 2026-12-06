import { PassThrough, Readable } from "node:stream";

import { afterEach, expect, jest, test } from "@jest/globals";

import { createDevStandServer, devStandEnabled } from "../../../dev/server.js";

let server;

afterEach(() => {
    jest.restoreAllMocks();
    server = null;
});
const env = { NODE_ENV: "development", NOTIFICATIONS_DEV_STAND: "1" };

function setup(
    run = async (scenario) => ({
        id: scenario.id,
        title: scenario.title,
        passed: true,
        snapshots: [],
        assertions: [],
    }),
) {
    server = createDevStandServer({ env, run });
    jest.spyOn(server, "address").mockReturnValue({ port: 3001 });

    return 3001;
}
function call(port, pathname, { method = "GET", data, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
        const req = Readable.from(data === undefined ? [] : [data]);

        Object.assign(req, {
            url: pathname,
            method,
            headers: {
                host: `127.0.0.1:${port}`,
                ...Object.fromEntries(
                    Object.entries(headers).map(([key, value]) => [
                        key.toLowerCase(),
                        value,
                    ]),
                ),
            },
        });
        const responseHeaders = {};
        const res = {
            headersSent: false,
            setHeader(key, value) {
                responseHeaders[key.toLowerCase()] = value;
            },
            writeHead(status, values = {}) {
                this.statusCode = status;
                this.headersSent = true;

                for (const [key, value] of Object.entries(values)) {
                    this.setHeader(key, value);
                }
            },
            end(body = "") {
                resolve({
                    status: this.statusCode,
                    body: String(body),
                    headers: responseHeaders,
                });
            },
        };

        try {
            server.emit("request", req, res);
        } catch (error) {
            reject(error);
        }
    });
}

test.each([
    {},
    { NODE_ENV: "production", NOTIFICATIONS_DEV_STAND: "1" },
    { NODE_ENV: "development" },
    { NODE_ENV: "test", NOTIFICATIONS_DEV_STAND: "1" },
])("stand refuses a normal app environment %p", (value) => {
    expect(devStandEnabled(value)).toBe(false);
    expect(() => createDevStandServer({ env: value })).toThrow();
});
test("catalog and page are served locally with no arbitrary paths", async () => {
    const port = setup();
    const catalog = await call(port, "/api/scenarios");

    expect(JSON.parse(catalog.body).length).toBeGreaterThan(20);
    expect((await call(port, "/")).body).toContain("Проверка сценариев");
    const theme = await call(port, "/theme.js");

    expect(theme.status).toBe(200);
    expect(theme.headers["content-type"]).toContain("text/javascript");
    expect((await call(port, "/public/theme.js")).status).toBe(404);
    expect((await call(port, "/../package.json")).status).toBe(404);
    expect(
        (
            await call(port, "/api/scenarios", {
                headers: { Host: `outside.example:${port}` },
            })
        ).status,
    ).toBe(403);
});
test("unknown scenarios and cross-origin requests never start a runner", async () => {
    const run = jest.fn();
    const port = setup(run);

    expect(
        (await call(port, "/api/runs", { method: "POST", data: "{}" })).status,
    ).toBe(415);
    expect(
        (
            await call(port, "/api/runs", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                data: '{"scenarioId":"arbitrary"}',
            })
        ).status,
    ).toBe(400);
    expect(
        (
            await call(port, "/api/runs", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Origin: "https://outside.example",
                },
                data: '{"scenarioId":"mobile"}',
            })
        ).status,
    ).toBe(403);
    expect(run).not.toHaveBeenCalled();
});
test("a running job rejects overlap and publishes its result", async () => {
    let finish;
    const run = jest.fn(
        (scenario) =>
            new Promise((resolve) => {
                finish = () =>
                    resolve({
                        id: scenario.id,
                        passed: true,
                        snapshots: [],
                        assertions: [],
                    });
            }),
    );
    const port = setup(run);
    const input = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        data: '{"scenarioId":"mobile"}',
    };
    const created = await call(port, "/api/runs", input);

    expect(created.status).toBe(202);
    expect((await call(port, "/api/runs", input)).status).toBe(409);
    finish();
    await new Promise((resolve) => setImmediate(resolve));
    const result = JSON.parse(
        (await call(port, `/api/runs/${JSON.parse(created.body).id}`)).body,
    );

    expect(result.status).toBe("complete");
    expect(result.results[0].passed).toBe(true);
});
test("a null JSON body is a client error and never starts a runner", async () => {
    const run = jest.fn();
    const port = setup(run);
    const result = await call(port, "/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        data: "null",
    });

    expect(result.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
});

test("concurrent request bodies start only one stand run", async () => {
    const finishes = [];
    const run = jest.fn(
        (scenario) =>
            new Promise((resolve) => {
                finishes.push(() =>
                    resolve({
                        id: scenario.id,
                        passed: true,
                        snapshots: [],
                        assertions: [],
                    }),
                );
            }),
    );
    const port = setup(run);
    const start = () => {
        const req = new PassThrough();

        Object.assign(req, {
            url: "/api/runs",
            method: "POST",
            headers: {
                host: `127.0.0.1:${port}`,
                "content-type": "application/json",
            },
        });
        const response = new Promise((resolve) => {
            const res = {
                headersSent: false,
                setHeader() {},
                writeHead(status) {
                    this.statusCode = status;
                    this.headersSent = true;
                },
                end() {
                    resolve(this.statusCode);
                },
            };

            server.emit("request", req, res);
        });

        return { req, response };
    };
    const first = start(),
        second = start();

    first.req.end('{"scenarioId":"mobile"}');
    second.req.end('{"scenarioId":"mobile"}');

    try {
        expect(
            (await Promise.all([first.response, second.response])).sort(),
        ).toEqual([202, 409]);
        expect(run).toHaveBeenCalledTimes(1);
        expect(
            (
                await call(port, "/api/runs", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    data: '{"scenarioId":"mobile"}',
                })
            ).status,
        ).toBe(409);
    } finally {
        finishes.forEach((finish) => finish());
        await new Promise((resolve) => setImmediate(resolve));
    }

    expect(
        (
            await call(port, "/api/runs", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                data: "null",
            })
        ).status,
    ).toBe(400);
});
