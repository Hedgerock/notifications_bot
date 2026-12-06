import { readFileSync } from "node:fs";

// Load once per module, independently of the process working directory.
export const commitScheduleBaselineScript = readFileSync(
    new URL("../lua/commitScheduleBaseline.lua", import.meta.url),
    "utf8",
);

export const changeReservationScript = readFileSync(
    new URL("../lua/changeReservation.lua", import.meta.url),
    "utf8",
);
