import { expect, jest, test } from "@jest/globals";
import { Sequelize } from "sequelize";

let orm, models;

jest.unstable_mockModule("../../../constants/AppCoreConstantsClass.js", () => ({
    AppCoreConstants: {
        get ORM() {
            return orm;
        },
        get ORM_ENTITIES() {
            return models;
        },
    },
}));

test("recipient queries compile against the actual Sequelize entities without a database connection", async () => {
    orm = new Sequelize("notifications_unit", "test", "test", {
        dialect: "postgres",
        logging: false,
    });

    try {
        const { default: Entities } =
            await import("../../../constants/EntitiesClass.js");

        models = new Entities(orm);
        const query = jest.spyOn(orm, "query").mockResolvedValue(null);
        const { notificationTargetRepository: repository } =
            await import("../../../service/notification/repository/NotificationTargetRepository.js");

        await repository.getUser("42");
        await repository.getGroup("-100");
        await repository.getLinkedSubscription("99");
        const sql = query.mock.calls.map(([text]) =>
            typeof text === "string" ? text : text.query,
        );

        expect(sql).toHaveLength(3);
        expect(sql[0]).toContain('AS "queues"');
        expect(sql[0]).toContain('AS "time"');
        expect(sql[1]).toContain('AS "groupQueues"');
        expect(sql[1]).toContain('AS "time"');
        expect(sql[2]).toContain('"social_media_id"');
        expect(sql[2]).not.toContain(" JOIN ");
    } finally {
        await orm.close();
        jest.restoreAllMocks();
    }
});
