import { randomUUID } from "node:crypto";

import { getRows } from "../../utils/index.js";
import { RedisParent } from "../parent/RedisParent.js";
import { IntervalTimeConstants } from "../../constants/index.js";
import { AppCoreConstants } from "../../constants/AppCoreConstantsClass.js";
import {
    getScheduleDate,
    getScheduleIndexes,
    parseScheduleInterval,
} from "../../utils/scheduleTime.js";
import { ScheduleViewChangedError } from "../../utils/ScheduleViewChangedError.js";

/**
 * @implements Startable
 */
class ScrapperService extends RedisParent {
    #ttlSeconds = Math.floor(
        IntervalTimeConstants.SCRAPPER_INTERVAL_TIMEOUT_IN_MILLIS / 1_000,
    );
    #isInitiated = false;
    /** @type {Promise<ActiveSchedule> | null} */
    #rowsRequest = null;

    async init() {
        if (this.#isInitiated) {
            return;
        }

        await this.getCurrentSchedule();
    }

    async #revalidateRows() {
        const scheduleDate = getScheduleDate(new Date());
        const { rows, tomorrowRows } = await getRows();
        const fetchedAt = new Date();

        if (getScheduleDate(fetchedAt) !== scheduleDate) {
            throw new Error(
                "Во время сбора графика изменился календарный день; требуется повторный сбор",
            );
        }

        if (
            !Array.isArray(rows) ||
            (tomorrowRows !== null && !Array.isArray(tomorrowRows))
        ) {
            throw new TypeError(
                "Результат сбора должен содержать rows: Rows[] и tomorrowRows: Rows[] | null",
            );
        }

        this.#validateRowsTimes(rows);

        if (tomorrowRows !== null) {
            this.#validateRowsTimes(tomorrowRows);
        }

        /** @type {ScheduleSnapshot} */
        const snapshot = {
            schemaVersion: 1,
            scheduleDate,
            fetchedAt: fetchedAt.toISOString(),
            rows,
            tomorrowRows,
        };

        const active = { schemaVersion: 1, revision: randomUUID(), snapshot };
        const transaction = AppCoreConstants.REDIS.multi()
            .set(
                this._scrapper_service_last_successful_snapshot_key,
                JSON.stringify(snapshot),
            )
            .set(
                this._scrapper_service_active_schedule_key,
                JSON.stringify(active),
                {
                    EX: this.#ttlSeconds,
                },
            );

        await transaction
            .del(this._scrapper_service_rows_key)
            .del(this._scrapper_service_tomorrow_rows_key)
            .del(this._queue_service_involved_queues_key)
            .del(this._queue_service_tomorrow_involved_queues_key)
            .del(this._html_service_html_key)
            .exec();

        return active;
    }

    #validateRowsTimes(rows) {
        for (const row of rows) {
            if (row.time) {
                parseScheduleInterval(row.time);
            }
        }
    }

    #validateActive(active) {
        const snapshot = active?.snapshot;

        if (
            active?.schemaVersion !== 1 ||
            typeof active.revision !== "string" ||
            !active.revision ||
            snapshot?.schemaVersion !== 1 ||
            typeof snapshot.scheduleDate !== "string" ||
            typeof snapshot.fetchedAt !== "string" ||
            !Number.isFinite(Date.parse(snapshot.fetchedAt)) ||
            !Array.isArray(snapshot.rows) ||
            (snapshot.tomorrowRows !== null &&
                !Array.isArray(snapshot.tomorrowRows))
        ) {
            throw new TypeError("Некорректный активный снимок графика");
        }

        this.#validateRowsTimes(snapshot.rows);

        if (snapshot.tomorrowRows !== null) {
            this.#validateRowsTimes(snapshot.tomorrowRows);
        }
    }

    #isFresh(active, date = new Date()) {
        const age = date.getTime() - Date.parse(active.snapshot.fetchedAt);

        return (
            active.snapshot.scheduleDate === getScheduleDate(date) &&
            age >= 0 &&
            age < this.#ttlSeconds * 1000
        );
    }

    #assertFresh(active, date = new Date()) {
        if (!this.#isFresh(active, date)) {
            throw new ScheduleViewChangedError(
                "График устарел во время обработки; требуется повторный запрос",
            );
        }
    }

    /**
     * Снимок для восстановления; не является источником актуального графика.
     * @returns {Promise<ScheduleSnapshot | null>}
     */
    async getLastSuccessfulSnapshot() {
        const snapshot = await this._getRedisValue(
            this._scrapper_service_last_successful_snapshot_key,
        );

        return snapshot === null ? null : JSON.parse(snapshot);
    }

    /**
     *
     * @returns {Promise<ActiveSchedule>}
     */
    getCurrentSchedule() {
        if (!this.#rowsRequest) {
            this.#rowsRequest = this.#loadCurrentSchedule().finally(() => {
                this.#rowsRequest = null;
            });
        }

        return this.#rowsRequest;
    }

    async #loadCurrentSchedule() {
        if (this.#isInitiated) {
            const raw = await this._getRedisValue(
                this._scrapper_service_active_schedule_key,
            );

            if (raw) {
                const active = JSON.parse(raw);

                this.#validateActive(active);

                if (this.#isFresh(active)) {
                    return active;
                }
            }
        }

        const active = await this.#revalidateRows();

        this.#assertFresh(active);
        this.#isInitiated = true;

        return active;
    }

    async getScheduleView() {
        const active = await this.getCurrentSchedule();
        const observedAt = new Date();

        this.#assertFresh(active, observedAt);

        return {
            ...active,
            observedAt,
            dateKey: active.snapshot.scheduleDate,
            tomorrowDate: getScheduleDate(observedAt, 1),
            ...getScheduleIndexes(active.snapshot.rows, observedAt),
        };
    }

    assertScheduleViewCurrent(view) {
        const now = new Date();

        this.#assertFresh(view, now);
        const indexes = getScheduleIndexes(view.snapshot.rows, now);

        if (
            indexes.activeIndex !== view.activeIndex ||
            indexes.remainingIndex !== view.remainingIndex
        ) {
            throw new ScheduleViewChangedError(
                "Интервал графика изменился во время обработки; требуется повторный запрос",
            );
        }
    }

    async getCurrentRows() {
        return (await this.getScheduleView()).snapshot.rows;
    }

    /**
     *
     * @returns {Promise<Rows[]>}
     */
    async getCurrentRowsFromActiveIndex() {
        const view = await this.getScheduleView();

        return view.remainingIndex >= 0
            ? view.snapshot.rows.slice(view.remainingIndex)
            : [];
    }

    async getTomorrowCurrentRows() {
        return (await this.getScheduleView()).snapshot.tomorrowRows;
    }

    async getActiveIndex() {
        return (await this.getScheduleView()).activeIndex;
    }

    async getNextActiveIndex() {
        return (await this.getScheduleView()).nextIndex;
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
