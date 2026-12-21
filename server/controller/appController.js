import jwt from "jsonwebtoken";

import {
    clients,
    IntervalTimeConstants,
    JwtExpirationTimes,
    ResponseStatus,
    UserRoles,
} from "../constants/index.js";
import { sessionCleanerWorker } from "../workers/index.js";
import { getHtmlService } from "../service/index.js";
import { initFinalHtml } from "../utils/htmlUtils/index.js";
import { appStatusNotificationWorker } from "../workers/appStatusNotificationWorker.js";
import { AppCoreConstants } from "../constants/AppCoreConstantsClass.js";
import { writeScheduleEvent } from "../utils/scheduleEvents.js";

/**
 *
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {ExpressResponse}
 */
export function login(req, res) {
    const { username, password } = /** @type {AuthFields} */ req.body;

    const isAdmin =
        username === AppCoreConstants.ADMIN_USER &&
        password === AppCoreConstants.ADMIN_PASSWORD;

    if (isAdmin) {
        /**
         * @type {JwtTokenFields}
         */
        const jwtContent = {
            role: UserRoles.ADMIN,
        };

        /**
         *
         * @type {JwtPropertyFields}
         */
        const jwtProperties = {
            expiresIn: JwtExpirationTimes["1_HOUR"],
        };

        const token = jwt.sign(
            jwtContent,
            AppCoreConstants.JWT_SECRET,
            jwtProperties,
        );

        return res.json({ token });
    }

    res.status(ResponseStatus.UNAUTHORIZED).json({
        message: "Неверный логин или пароль",
    });
}

/**
 *
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<ExpressResponse>}
 */
export async function shutdown(req, res) {
    try {
        await sessionCleanerWorker({
            isShutdownOption: true,
        });
        await appStatusNotificationWorker("off");

        await AppCoreConstants.NOTIFICATIONS.whenCurrentJobsFinished();
        await AppCoreConstants.REDIS.quit();
        await AppCoreConstants.NOTIFICATIONS.close();

        res.json({
            message:
                "Произошла инициализация отключения системы. Все активные сессии инвалидированы",
        });
    } catch (e) {
        res.status(ResponseStatus.INTERNAL_ERROR).json({
            message: "Произошла ошибка при остановки сервера",
            error: e.message,
        });
    }
}

/**
 *
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<ExpressResponse>}
 */
export async function turnUp(req, res) {
    setTimeout(() => {}, IntervalTimeConstants.TIME_BEFORE_TURN_UP_IN_MILLIS);

    try {
        await appStatusNotificationWorker("on");
        res.json({
            message: "Произошел процесс включения сервера",
        });
    } catch (e) {
        res.status(ResponseStatus.INTERNAL_ERROR).json({
            message: "Произошла ошибка при запуске сервера",
            error: e.message,
        });
    }
}

/**
 *
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<ExpressResponse>}
 */
export async function mainRootFunction(req, res) {
    try {
        const htmlService = getHtmlService();
        const view = await htmlService.getHtmlView();

        res.send(initFinalHtml(view.html, view.dayInfo, view));
    } catch (e) {
        console.error(e);
        res.status(ResponseStatus.INTERNAL_ERROR).send(
            initFinalHtml("", null, { available: false }),
        );
    }
}

/**
 *
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {ExpressResponse}
 */
export async function eventsRootFunction(req, res) {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    let closed = false;

    clients.push(res);
    req.on("close", () => {
        closed = true;
        const idx = clients.indexOf(res);

        if (idx !== -1) {
            clients.splice(idx, 1);
        }
    });

    try {
        const view = await getHtmlService().getHtmlView();

        if (!closed) {
            writeScheduleEvent(res, {
                available: true,
                html: view.html,
                heading: view.heading,
                dateKey: view.dateKey,
                fetchedAt: view.fetchedAt,
            });
        }
    } catch (error) {
        console.error("Не удалось получить начальное состояние графика", error);

        if (!closed) {
            writeScheduleEvent(res, {
                available: false,
                message: "Актуальный график временно недоступен.",
            });
        }
    }
}
