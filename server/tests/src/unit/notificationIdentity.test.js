import { expect, test } from "@jest/globals";

import { createNotificationEvent } from "../../../utils/notificationEvent.js";

const fields = {
    notification_for: "user",
    user_id: "42",
    schedule_date: "2026-12-04",
    time_before_notify: 30,
};
const queue = {
    code: "2.1",
    content: { time: "10:00-10:30", value: ["🔴 10:00-10:30"] },
};
const event = (extra = {}, q = queue) =>
    createNotificationEvent({ ...fields, ...extra }, q);

test("event and state IDs are deterministic, versioned, and not raw recipient data", () => {
    expect(event().id).toMatch(/^outage-v1-[a-f0-9]{64}$/);
    expect(event().stateKey).toMatch(/^notification:delivery:v1:[a-f0-9]{64}$/);
    expect(event()).toEqual(event());
});
test("collection revision, lead, status, and canonical numeric ID spelling do not create another event", () => {
    expect(
        event(
            { user_id: 42, time_before_notify: 120, revision: "new" },
            {
                ...queue,
                content: { ...queue.content, value: ["🟠 10:00-10:30"] },
            },
        ).id,
    ).toBe(event().id);
    expect(event({ user_id: "00042" }).id).toBe(event().id);
});
test("a group is identified by its chat, independently of who created its link", () => {
    expect(
        event({ notification_for: "group", group_id: "-100", user_id: "42" })
            .id,
    ).toBe(
        event({ notification_for: "group", group_id: -100, user_id: "99" }).id,
    );
});
test.each([
    { user_id: "43" },
    { schedule_date: "2026-12-05" },
    { notification_for: "group", group_id: "42" },
])(
    "recipient, calendar date, and recipient type separate events: %p",
    (change) => {
        expect(event(change).id).not.toBe(event().id);
    },
);
test.each([
    { code: "3.1", content: queue.content },
    { ...queue, content: { ...queue.content, time: "10:01-10:30" } },
    { ...queue, content: { ...queue.content, time: "10:00-11:00" } },
])("queue and either interval boundary separate events", (other) =>
    expect(event({}, other).id).not.toBe(event().id),
);
test("equivalent hour spelling and midnight endpoints use the same identity", () => {
    const q = (range) => ({
        ...queue,
        content: { ...queue.content, time: range },
    });

    expect(event({}, q("9:00 - 9:30")).id).toBe(event({}, q("09:00-09:30")).id);
    expect(event({}, q("23:30-00:00")).id).toBe(event({}, q("23:30-24:00")).id);
});
test.each([
    { schedule_date: undefined },
    { schedule_date: "2026-02-30" },
    { notification_for: "other" },
    { user_id: undefined },
    { user_id: Number.MAX_SAFE_INTEGER + 1 },
])("rejects incomplete or unsafe identity %p", (change) =>
    expect(() => event(change)).toThrow(TypeError),
);
