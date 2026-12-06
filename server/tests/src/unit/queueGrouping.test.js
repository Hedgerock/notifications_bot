import {
    afterAll,
    afterEach,
    beforeEach,
    expect,
    jest,
    test,
} from "@jest/globals";

const statusEnv = {
    STATUS_ENABLE: "on",
    STATUS_PROBABLY: "maybe",
    STATUS_OFF: "off",
    STATUS_SURE_OFF: "sure-off",
};
const originalEnv = Object.fromEntries(
    Object.keys(statusEnv).map((key) => [key, process.env[key]]),
);
const getScheduleView = jest.fn();
const assertScheduleViewCurrent = jest.fn();
let findGroups;
let generate;
let getTimes;
let getQueue;

jest.unstable_mockModule(
    "../../../service/scrapper/ScrapperService.js",
    () => ({
        getScrapper: () => ({ getScheduleView, assertScheduleViewCurrent }),
    }),
);
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {},
}));

beforeEach(async () => {
    jest.resetModules();
    Object.assign(process.env, statusEnv);
    getScheduleView.mockReset();
    assertScheduleViewCurrent.mockReset();
    ({ findIndexesOfCurrentQueues: findGroups } =
        await import("../../../utils/findIndexesOfCurrentQueues.js"));
    ({ generateQueueContent: generate } =
        await import("../../../utils/generateQueueContent.js"));
    ({ getTimes } =
        await import("../../../utils/telegramBotUtils/commands/utils/getTimes.js"));
    ({ getQueue } = await import("../../../service/queue/QueueService.js"));
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
        if (value === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = value;
        }
    }
});

function row(time, status = "off", code = "2.1") {
    return {
        time,
        isCurrent: false,
        values: [{ content: code, className: `cell status ${status}` }],
    };
}

const cases = [
    { name: "empty table", rows: [], groups: [], times: [] },
    {
        name: "one enabled row",
        rows: [row("10:00-10:30", "on")],
        groups: [],
        times: [],
    },
    {
        name: "one outage row",
        rows: [row("10:00-10:30")],
        groups: [[0, 0]],
        times: ["10:00-10:30"],
    },
    {
        name: "one possible outage",
        rows: [row("10:00-10:30", "maybe")],
        groups: [[0, 0]],
        times: ["10:00-10:30"],
    },
    {
        name: "one sure outage",
        rows: [row("10:00-10:30", "sure-off")],
        groups: [[0, 0]],
        times: ["10:00-10:30"],
    },
    {
        name: "enabled last row",
        rows: [row("10:00-10:30"), row("10:30-11:00", "on")],
        groups: [[0, 0]],
        times: ["10:00-10:30"],
    },
    {
        name: "outage last row",
        rows: [row("10:00-10:30", "on"), row("10:30-11:00")],
        groups: [[1, 1]],
        times: ["10:30-11:00"],
    },
    {
        name: "continuous outage rows",
        rows: [row("10:00-10:30"), row("10:30-11:00")],
        groups: [[0, 1]],
        times: ["10:00-11:00"],
    },
    {
        name: "a group followed by an enabled last row",
        rows: [
            row("10:00-10:30"),
            row("10:30-11:00"),
            row("11:00-11:30", "on"),
        ],
        groups: [[0, 1]],
        times: ["10:00-11:00"],
    },
    {
        name: "alternating statuses",
        rows: [
            row("10:00-10:30"),
            row("10:30-11:00", "on"),
            row("11:00-11:30"),
            row("11:30-12:00", "on"),
        ],
        groups: [
            [0, 0],
            [2, 2],
        ],
        times: ["10:00-10:30", "11:00-11:30"],
    },
    {
        name: "a time gap",
        rows: [row("10:00-10:30"), row("11:00-11:30")],
        groups: [
            [0, 0],
            [1, 1],
        ],
        times: ["10:00-10:30", "11:00-11:30"],
    },
    {
        name: "overlapping intervals",
        rows: [row("10:00-11:00"), row("10:30-11:30")],
        groups: [
            [0, 0],
            [1, 1],
        ],
        times: ["10:00-11:00", "10:30-11:30"],
    },
    {
        name: "a heading before the data",
        rows: [{ time: null, values: [] }, row("10:00-10:30")],
        groups: [[1, 1]],
        times: ["10:00-10:30"],
    },
    {
        name: "a heading between data rows",
        rows: [
            row("10:00-10:30"),
            { time: null, values: [] },
            row("10:30-11:00"),
        ],
        groups: [
            [0, 0],
            [2, 2],
        ],
        times: ["10:00-10:30", "10:30-11:00"],
    },
    {
        name: "a zero-length interval",
        rows: [row("10:00-10:00")],
        groups: [],
        times: [],
    },
    {
        name: "end at midnight",
        rows: [row("23:00-23:30"), row("23:30-00:00")],
        groups: [[0, 1]],
        times: ["23:00-00:00"],
    },
    {
        name: "no joining the end and beginning of the same date",
        rows: [row("23:30-24:00"), row("00:00-00:30")],
        groups: [
            [0, 0],
            [1, 1],
        ],
        times: ["23:30-24:00", "00:00-00:30"],
    },
    {
        name: "one-digit hours",
        rows: [row("9:00-9:30"), row("09:30-10:00")],
        groups: [[0, 1]],
        times: ["9:00-10:00"],
    },
];

test.each(cases)("groups and renders $name", ({ rows, groups, times }) => {
    const actual = findGroups(rows, ["2.1"], "2.1");

    expect(actual).toEqual(groups);
    expect(generate(actual, "2.1", rows).map((group) => group.time)).toEqual(
        times,
    );
});

test("different known outage statuses remain one block and retain every slot status", () => {
    const rows = [
        row("10:00-10:30", "maybe"),
        row("10:30-11:00"),
        row("11:00-11:30", "sure-off"),
    ];

    expect(generate(findGroups(rows, ["2.1"], "2.1"), "2.1", rows)).toEqual([
        {
            time: "10:00-11:30",
            value: ["🟠 10:00-10:30", "🔴 10:30-11:00", "🔴 11:00-11:30"],
        },
    ]);
});

test("the queue code selects its own cell without using a neighbour's status", () => {
    const rows = [row("10:00-10:30"), row("10:30-11:00", "on")];

    rows[0].values.unshift({ content: "2.2", className: "cell status on" });
    rows[1].values.unshift({ content: "2.2", className: "cell status off" });
    expect(findGroups(rows, ["2.1", "2.2"], "2.1")).toEqual([[0, 0]]);
    expect(findGroups(rows, ["2.1", "2.2"], "2.2")).toEqual([[1, 1]]);
});

test("CSS class position and extra whitespace do not change the known status", () => {
    const rows = [row("10:00-10:30")];

    rows[0].values[0].className = " extra\t off  cell status ";
    expect(generate(findGroups(rows, ["2.1"], "2.1"), "2.1", rows)).toEqual([
        { time: "10:00-10:30", value: ["🔴 10:00-10:30"] },
    ]);
});

test("whitespace around the time separator is normalized in summaries and slots", () => {
    const rows = [row(" 10:00 - 10:30 "), row("10:30-11:00")];

    expect(generate(findGroups(rows, ["2.1"], "2.1"), "2.1", rows)).toEqual([
        { time: "10:00-11:00", value: ["🔴 10:00-10:30", "🔴 10:30-11:00"] },
    ]);
});

test("grouping and rendering do not mutate the cached source rows", () => {
    const rows = [row("10:00-10:30"), row("10:30-11:00", "on")];

    for (const current of rows) {
        current.values.forEach(Object.freeze);
        Object.freeze(current.values);
        Object.freeze(current);
    }

    Object.freeze(rows);
    expect(generate(findGroups(rows, ["2.1"], "2.1"), "2.1", rows)).toEqual([
        { time: "10:00-10:30", value: ["🔴 10:00-10:30"] },
    ]);
});

test.each([
    ["empty cells", { time: "10:00-10:30", values: [] }],
    ["missing selected cell", row("10:00-10:30", "off", "2.2")],
    ["missing cells array", { time: "10:00-10:30" }],
    ["empty status", row("10:00-10:30", "")],
    ["unknown status", row("10:00-10:30", "unexpected")],
    ["conflicting statuses", row("10:00-10:30", "off on")],
    [
        "duplicate selected cells",
        {
            time: "10:00-10:30",
            values: [...row("x").values, ...row("x").values],
        },
    ],
    ["invalid time", row("not-a-time")],
])(
    "rejects %s rather than presenting incomplete data as a schedule",
    (name, value) => {
        expect(() => findGroups([value], ["2.1"], "2.1")).toThrow(TypeError);
        expect(() => generate([[0, 0]], "2.1", [value])).toThrow(TypeError);
    },
);

test.each([
    ["an enabled row", [row("10:00-10:30"), row("10:30-11:00", "on")]],
    ["a time gap", [row("10:00-10:30"), row("11:00-11:30")]],
    ["a heading", [row("10:00-10:30"), { time: null, values: [] }]],
])("rendering rejects a supplied range containing %s", (name, rows) => {
    expect(() => generate([[0, 1]], "2.1", rows)).toThrow(TypeError);
});

test.each([
    [-1, 0],
    [1, 0],
    [0, 2],
    [0.5, 1],
])("rejects invalid range indexes %j", (...range) => {
    expect(() =>
        generate([range], "2.1", [row("10:00-10:30"), row("10:30-11:00")]),
    ).toThrow(RangeError);
});

function view(rows, tomorrowRows = rows, revision = "fixture") {
    return {
        revision,
        dateKey: "2026-12-03",
        tomorrowDate: "2026-12-04",
        remainingIndex: 0,
        snapshot: { rows, tomorrowRows },
    };
}

test.each([false, true])(
    "QueueService and getTimes exclude the enabled final slot (tomorrow: %s)",
    async (tomorrow) => {
        const rows = [row("10:00-10:30"), row("10:30-11:00", "on")];

        getScheduleView.mockResolvedValue(view(rows));
        const queue = getQueue();

        jest.spyOn(queue, "getQueues").mockReturnValue([{ code: "2.1" }]);
        const { startIndex, actualQueuesKeys, actualSelectedRows } =
            await queue.getInvolvedQueues(tomorrow);

        expect(
            getTimes(startIndex, actualQueuesKeys, actualSelectedRows),
        ).toEqual({
            2.1: [{ time: "10:00-10:30", value: ["🔴 10:00-10:30"] }],
        });
    },
);

test("an incomplete new revision cannot return an older cached schedule and a later valid revision can recover", async () => {
    const queue = getQueue();

    jest.spyOn(queue, "getQueues").mockReturnValue([{ code: "2.1" }]);
    getScheduleView.mockResolvedValue(
        view([row("10:00-10:30")], null, "first"),
    );
    await queue.getInvolvedQueues();
    getScheduleView.mockResolvedValue(
        view([{ time: "10:00-10:30", values: [] }], null, "incomplete"),
    );
    await expect(queue.getInvolvedQueues()).rejects.toThrow(TypeError);
    getScheduleView.mockResolvedValue(
        view([row("11:00-11:30")], null, "recovered"),
    );
    const result = await queue.getInvolvedQueues();

    expect(
        getTimes(
            result.startIndex,
            result.actualQueuesKeys,
            result.actualSelectedRows,
        ),
    ).toEqual({
        2.1: [{ time: "11:00-11:30", value: ["🔴 11:00-11:30"] }],
    });
});
