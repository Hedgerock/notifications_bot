import { AppCoreConstants } from "../../../constants/AppCoreConstantsClass.js";
import { Aliases } from "../../../db/constants/index.js";

/** Delivery admission reads PostgreSQL directly, without the planning/UI caches. */
class NotificationTargetRepository {
    getUser(userId) {
        const models = AppCoreConstants.ORM_ENTITIES;

        return models.User.findOne({
            where: { social_media_id: userId },
            include: [
                { model: models.Queue, as: Aliases.users_Queue_alias },
                {
                    model: models.TimeBeforeNotification,
                    as: Aliases.users_TimeBeforeNotification_alias,
                },
            ],
        });
    }

    getGroup(groupId) {
        const models = AppCoreConstants.ORM_ENTITIES;

        return models.Group.findOne({
            where: { group_id: groupId },
            include: [
                { model: models.Queue, as: Aliases.groups_Queue_alias },
                {
                    model: models.TimeBeforeNotification,
                    as: Aliases.groups_TimeBeforeNotification_alias,
                },
            ],
        });
    }

    getLinkedSubscription(userId) {
        return AppCoreConstants.ORM_ENTITIES.User.findOne({
            where: { social_media_id: userId },
            attributes: ["is_subscriber"],
        });
    }
}

export const notificationTargetRepository = new NotificationTargetRepository();
