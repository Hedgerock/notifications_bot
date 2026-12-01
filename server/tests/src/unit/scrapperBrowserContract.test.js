import {expect, jest, test} from "@jest/globals";

const rows = [{time: "10:00-10:30", isCurrent: true, values: []}];
const tomorrowRows = [{time: "11:00-11:30", isCurrent: false, values: []}];
const getRows = jest.fn().mockResolvedValue({rows, tomorrowRows});
const redis = {
    del: jest.fn().mockResolvedValue(1),
    set: jest.fn().mockResolvedValue("OK"),
    get: jest.fn().mockResolvedValue(JSON.stringify(rows))
};

jest.unstable_mockModule("../../../utils/index.js", () => ({
    getRows,
    isRowOfCurrentTime: time => time === "10:00-10:30"
}));
jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {REDIS: redis}
}));

const {getScrapper} = await import("../../../service/scrapper/ScrapperService.js");

test("initializes the scraper with data-only results from getRows", async () => {
    const scrapper = getScrapper();

    await scrapper.init();

    await expect(scrapper.getCurrentRows()).resolves.toEqual(rows);
    await expect(scrapper.getTomorrowCurrentRows()).resolves.toEqual(tomorrowRows);
    expect(getRows).toHaveBeenCalledTimes(1);
});
