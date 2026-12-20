export class ScheduleViewChangedError extends Error {
    constructor(message) {
        super(message);
        this.name = "ScheduleViewChangedError";
        this.code = "SCHEDULE_VIEW_CHANGED";
    }
}
