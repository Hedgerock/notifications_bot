import { getQueue } from "../../service/index.js";
import { renderScheduleTable } from "./scheduleTable.js";

export function buildTable(rows, date = new Date()) {
    return renderScheduleTable(rows, getQueue().getQueues(), date);
}
