import { spawn } from "node:child_process";
import { mkdtemp, readFile, rmdir, unlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const serverRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
);
const active = new Set();

export function stopScenarioChildren() {
    for (const child of active) {
        child.kill();
    }
}

export async function runScenario(scenario) {
    const directory = await mkdtemp(
        path.join(tmpdir(), "notifications-dev-stand-"),
    );
    const reportFile = path.join(directory, "jest-result.json");
    const captureFile = path.join(directory, "snapshots.jsonl");

    try {
        const jestEntry =
            process.env.NOTIFICATIONS_STAND_JEST ??
            require.resolve("jest/bin/jest");
        const pattern =
            "^" +
            scenario.testName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
            "$";
        const args = [
            "--experimental-vm-modules",
            jestEntry,
            "--runInBand",
            "--runTestsByPath",
            scenario.file,
            "--testNamePattern",
            pattern,
            "--json",
            "--outputFile",
            reportFile,
            "--silent",
        ];

        if (process.env.NOTIFICATIONS_STAND_MODULES) {
            args.push("--modulePaths", process.env.NOTIFICATIONS_STAND_MODULES);
        }

        const env = {
            NODE_ENV: "test",
            TZ: "UTC",
            NOTIFICATIONS_STAND_REPORT: directory,
        };

        for (const key of [
            "PATH",
            "Path",
            "SystemRoot",
            "WINDIR",
            "TEMP",
            "TMP",
            "USERPROFILE",
            "LOCALAPPDATA",
            "APPDATA",
            "SystemDrive",
        ]) {
            if (process.env[key]) {
                env[key] = process.env[key];
            }
        }

        const outcome = await new Promise((resolve, reject) => {
            const child = spawn(process.execPath, args, {
                cwd: serverRoot,
                env,
                windowsHide: true,
                stdio: ["ignore", "pipe", "pipe"],
            });

            active.add(child);
            let output = "",
                timedOut = false;
            const timer = setTimeout(() => {
                timedOut = true;
                child.kill();
            }, 30000);
            const collect = (chunk) => {
                output = (output + chunk.toString()).slice(-20000);
            };

            child.stdout.on("data", collect);
            child.stderr.on("data", collect);
            child.on("error", (error) => {
                clearTimeout(timer);
                active.delete(child);
                reject(error);
            });
            child.on("close", (code) => {
                clearTimeout(timer);
                active.delete(child);
                resolve({ code, output, timedOut });
            });
        });
        let report = null,
            snapshots = [];

        try {
            report = JSON.parse(await readFile(reportFile, "utf8"));
        } catch {}

        try {
            snapshots = (await readFile(captureFile, "utf8"))
                .trim()
                .split("\n")
                .filter(Boolean)
                .map((line) => JSON.parse(line));
        } catch {}

        const assertions = (report?.testResults ?? [])
            .flatMap((file) => file.assertionResults)
            .filter(
                (test) =>
                    test.status !== "pending" && test.status !== "skipped",
            );

        return {
            id: scenario.id,
            title: scenario.title,
            passed:
                outcome.code === 0 &&
                !outcome.timedOut &&
                assertions.length > 0 &&
                assertions.every((test) => test.status === "passed"),
            assertions: assertions.map((test) => ({
                name: test.fullName,
                status: test.status,
                failures: test.failureMessages,
            })),
            snapshots,
            diagnostic: outcome.code === 0 ? "" : outcome.output,
            timedOut: outcome.timedOut,
        };
    } finally {
        // Only these two files are created in this unique temporary directory.
        for (const file of [reportFile, captureFile]) {
            await unlink(file).catch((error) => {
                if (error.code !== "ENOENT") {
                    throw error;
                }
            });
        }

        await rmdir(directory);
    }
}
