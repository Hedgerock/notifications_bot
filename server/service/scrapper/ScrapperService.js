import {getRows, isRowOfCurrentTime} from "../../utils/index.js";
import {RedisParent} from "../parent/RedisParent.js";
import {IntervalTimeConstants} from "../../constants/index.js";
import {AppCoreConstants} from "../../constants/AppCoreConstantsClass.js";

/**
 * @implements Startable
 */
class ScrapperService extends RedisParent {
    #currentRows;
    #ttlSeconds = Math.floor(IntervalTimeConstants.SCRAPPER_INTERVAL_TIMEOUT_IN_MILLIS / 1_000);
    #activeIndex;
    #isInitiated = false;
    #tomorrowRows;
    /** @type {Promise<Rows[]> | null} */
    #rowsRequest = null;

    async init() {
        if (this.#isInitiated) return;

        await this.getCurrentRows();
    }

    async #revalidateRows() {
        const scheduleDate = this.#getScheduleDate(new Date());
        const { rows, tomorrowRows } = await getRows();
        const fetchedAt = new Date();

        if (this.#getScheduleDate(fetchedAt) !== scheduleDate) {
            throw new Error("Во время сбора графика изменился календарный день; требуется повторный сбор");
        }

        if (!Array.isArray(rows) || (tomorrowRows !== null && !Array.isArray(tomorrowRows))) {
            throw new TypeError("Результат сбора должен содержать rows: Rows[] и tomorrowRows: Rows[] | null");
        }

        const activeIndex = this.#findActiveIndex(rows);
        /** @type {ScheduleSnapshot} */
        const snapshot = {
            schemaVersion: 1,
            scheduleDate,
            fetchedAt: fetchedAt.toISOString(),
            rows,
            tomorrowRows
        };

        const transaction = AppCoreConstants.REDIS.multi()
            .set(this._scrapper_service_last_successful_snapshot_key, JSON.stringify(snapshot))
            .set(this._scrapper_service_rows_key, JSON.stringify(rows), {EX: this.#ttlSeconds});

        if (tomorrowRows !== null) {
            transaction.set(this._scrapper_service_tomorrow_rows_key, JSON.stringify(tomorrowRows), {EX: this.#ttlSeconds});
        } else {
            transaction.del(this._scrapper_service_tomorrow_rows_key);
        }

        await transaction
            .del(this._queue_service_involved_queues_key)
            .del(this._queue_service_tomorrow_involved_queues_key)
            .exec();

        this.#currentRows = rows;
        this.#tomorrowRows = tomorrowRows;
        this.#activeIndex = activeIndex;
    }

    #getScheduleDate(date) {
        const parts = new Intl.DateTimeFormat("en", {
            timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit"
        }).formatToParts(date);
        const value = type => parts.find(part => part.type === type).value;
        return `${value("year")}-${value("month")}-${value("day")}`;
    }

    #findActiveIndex(rows = this.#currentRows) {
        return rows.findIndex(row => {
            return isRowOfCurrentTime(row.time);
        })
    }

    /**
     * Снимок для восстановления; не является источником актуального графика.
     * @returns {Promise<ScheduleSnapshot | null>}
     */
    async getLastSuccessfulSnapshot() {
        const snapshot = await this._getRedisValue(this._scrapper_service_last_successful_snapshot_key);
        return snapshot === null ? null : JSON.parse(snapshot);
    }

    /**
     *
     * @returns {Promise<Rows[]>}
     */
    getCurrentRows() {
        if (!this.#rowsRequest) {
            this.#rowsRequest = this.#loadCurrentRows().finally(() => {
                this.#rowsRequest = null;
            });
        }

        return this.#rowsRequest;
    }

    async #loadCurrentRows() {
        if (this.#isInitiated) {
            const rows = await this._getRedisValue(this._scrapper_service_rows_key);

            if (rows) {
                this.#currentRows = JSON.parse(rows);
                return this.#currentRows;
            }
        }

        await this.#revalidateRows();
        this.#isInitiated = true;
        return this.#currentRows;
    }

    /**
     *
     * @returns {Promise<Rows[]>}
     */
    async getCurrentRowsFromActiveIndex() {
        const rows = await this.getCurrentRows();
        return rows.slice(this.#activeIndex);
    }

    async getTomorrowCurrentRows() {
        return this.#tomorrowRows;
    }

    async getActiveIndex() {
        return this.#activeIndex;
    }

    async getNextActiveIndex() {
        const currentRowsTotalIndexes = this.#currentRows.length - 1;
        const candidateIndex = this.#activeIndex + 1;

        return currentRowsTotalIndexes < candidateIndex ? 0 : candidateIndex;
    }
}

let scrapper;

/**
 *
 * @returns {ScrapperService}
 */
export function getScrapper() {
    if (!scrapper) {
        scrapper = new ScrapperService();
    }
    return scrapper;
}