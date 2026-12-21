import { buildTable } from "../../utils/htmlUtils/index.js";
import { getScrapper } from "../scrapper/ScrapperService.js";
import { getDayInfo } from "../../utils/getDayInfo.js";

/**
 * @implements Startable
 */
class HtmlService {
    #rendered;
    #lastBroadcast;

    async init() {
        const view = await this.getHtmlView();

        this.#lastBroadcast = {
            html: view.html,
            dateKey: view.dateKey,
            fetchedAt: view.fetchedAt,
        };
    }

    async getHtmlView() {
        const scrapperService = getScrapper();
        const view = await scrapperService.getScheduleView();
        const token = JSON.stringify([
            view.revision,
            view.dateKey,
            view.activeIndex,
        ]);

        if (this.#rendered?.token !== token) {
            const dayInfo = getDayInfo(false, view.observedAt);
            const html = buildTable(view.snapshot.rows, view.observedAt);
            const heading = `${dayInfo.day} ${dayInfo.modifiedDate}.${dayInfo.modifiedMonth}.${dayInfo.year}`;

            scrapperService.assertScheduleViewCurrent(view);
            this.#rendered = {
                token,
                html,
                dateKey: view.dateKey,
                dayInfo,
                heading,
                fetchedAt: view.snapshot.fetchedAt,
            };
        }

        scrapperService.assertScheduleViewCurrent(view);

        return this.#rendered;
    }

    /**
     *
     * @returns {Promise<string>}
     */
    async getHtmlContent() {
        return (await this.getHtmlView()).html;
    }

    /**
     *
     * @returns {Promise<{status: boolean, html: string}>}
     */
    async invalidateHtmlContent() {
        const view = await this.getHtmlView();
        const status =
            !this.#lastBroadcast ||
            this.#lastBroadcast.html !== view.html ||
            this.#lastBroadcast.dateKey !== view.dateKey ||
            this.#lastBroadcast.fetchedAt !== view.fetchedAt;

        if (status) {
            this.#lastBroadcast = {
                html: view.html,
                dateKey: view.dateKey,
                fetchedAt: view.fetchedAt,
            };
        }

        return {
            status,
            html: view.html,
            dateKey: view.dateKey,
            heading: view.heading,
            fetchedAt: view.fetchedAt,
        };
    }
}

let html;

/**
 *
 * @returns {HtmlService}
 */
export function getHtmlService() {
    if (!html) {
        html = new HtmlService();
    }

    return html;
}
