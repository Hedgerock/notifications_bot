import { LightStatus } from "../constants/index.js";

/** Resolves a single status class independently of class order and decoration. */
export function readLightStatus(className) {
    if (typeof className !== "string") {
        return null;
    }

    const classes = new Set(className.trim().split(/\s+/));
    const statuses = Object.values(LightStatus).filter(
        (status) =>
            typeof status.selector === "string" &&
            status.selector.length > 0 &&
            classes.has(status.selector),
    );

    return new Set(statuses.map((status) => status.selector)).size === 1
        ? statuses[0]
        : null;
}
