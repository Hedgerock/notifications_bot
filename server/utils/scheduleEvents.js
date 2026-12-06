export function encodeScheduleEvent(payload) {
    return `data: ${JSON.stringify(payload)}\n\n`;
}

const unavailableClients = new WeakSet();

export function writeScheduleEvent(res, payload) {
    if (res.destroyed || res.writableEnded) {
        return;
    }

    res.write(encodeScheduleEvent(payload));

    if (payload.available === false) {
        unavailableClients.add(res);
    } else {
        unavailableClients.delete(res);
    }
}

export function isScheduleUnavailable(res) {
    return unavailableClients.has(res);
}
