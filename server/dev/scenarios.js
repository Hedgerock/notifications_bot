export const scenarios = Object.freeze([
    {
        id: "mobile",
        category: "Внешний вид",
        title: "Три очереди со скриншота",
        description: "Подробный и компактный форматы на одинаковых интервалах.",
        file: "tests/src/unit/standPreviews.test.js",
        testName: "mobile reference preserves all intervals",
    },
    {
        id: "one",
        category: "Внешний вид",
        title: "Одна очередь",
        description: "Короткий график без лишнего заголовка интервала.",
        file: "tests/src/unit/standPreviews.test.js",
        testName: "single queue preview",
    },
    {
        id: "green",
        category: "Внешний вид",
        title: "Только зелёные интервалы",
        description: "Наличие питания сохраняется в сообщении.",
        file: "tests/src/unit/standPreviews.test.js",
        testName: "green schedule preview",
    },
    {
        id: "empty",
        category: "Внешний вид",
        title: "Пустой оставшийся график",
        description: "Явная подпись вместо пустого сообщения.",
        file: "tests/src/unit/standPreviews.test.js",
        testName: "empty remaining schedule preview",
    },
    {
        id: "time-alignment",
        category: "Внешний вид",
        title: "Выравнивание времени",
        description:
            "Одинаковая ширина диапазонов с цифрами 0 и 1 в обоих форматах.",
        file: "tests/src/unit/standPreviews.test.js",
        testName: "time alignment preview preserves narrow and wide digits",
    },
    {
        id: "possible-preview",
        category: "Возможное отключение",
        title: "Пять статусов в графике",
        description:
            "Жёлтый риск и оранжевая возможность питания имеют разные подписи и легенду.",
        file: "tests/src/unit/standPreviews.test.js",
        testName: "possible outage preview distinguishes all five statuses",
    },
    {
        id: "possible-all-queues",
        category: "Возможное отключение",
        title: "Все очереди с новым статусом",
        description:
            "12 очередей по 48 интервалов, пять статусов и лимит каждой части Telegram.",
        file: "tests/src/unit/standPreviews.test.js",
        testName:
            "possible outage previews respect the limit across all queues",
    },
    {
        id: "possible-reminder",
        category: "Возможное отключение",
        title: "Предупреждение без повторов",
        description:
            "Возможное отключение получает напоминание; неизменный график повторно не отправляется.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "possible outage sends an advance reminder and unchanged refreshes do not resend",
    },
    {
        id: "possible-to-planned",
        category: "Возможное отключение",
        title: "Риск → плановое",
        description:
            "Изменение только затронутого сегмента без повторной отправки всего графика.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "possible outage transition to planned sends only the changed segment",
    },
    {
        id: "possible-from-planned",
        category: "Возможное отключение",
        title: "Плановое → риск",
        description:
            "Снижение определённости отключения сохраняется как изменение статуса.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "possible outage transition from planned sends only the changed segment",
    },
    {
        id: "possible-to-enabled",
        category: "Возможное отключение",
        title: "Риск → есть свет",
        description:
            "Отмена возможного отключения отображается зелёным переходом.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "possible outage transition to enabled sends only the changed segment",
    },
    {
        id: "possible-from-enabled",
        category: "Возможное отключение",
        title: "Есть свет → риск",
        description:
            "Новый риск в ранее зелёном сегменте попадает в сравнение.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "possible outage transition from enabled sends only the changed segment",
    },
    {
        id: "possible-to-probably",
        category: "Возможное отключение",
        title: "Риск → питание возможно",
        description:
            "Жёлтый и оранжевый статусы не объединяются в одно состояние.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "possible outage transition to probably sends only the changed segment",
    },
    {
        id: "possible-from-probably",
        category: "Возможное отключение",
        title: "Питание возможно → риск",
        description:
            "Обратный переход сохраняет обе подписи в сообщении об изменении.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "possible outage transition from probably sends only the changed segment",
    },
    {
        id: "possible-to-extra",
        category: "Возможное отключение",
        title: "Риск → дополнительное",
        description:
            "Переход в дополнительное отключение сохраняет семантику SURE_OFF.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "possible outage transition to extra sends only the changed segment",
    },
    {
        id: "possible-from-extra",
        category: "Возможное отключение",
        title: "Дополнительное → риск",
        description:
            "Обратный переход подтверждается один раз и не повторяется без изменений.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "possible outage transition from extra sends only the changed segment",
    },
    {
        id: "all-queues",
        category: "Команды",
        title: "Все 12 очередей",
        description:
            "По 48 строк: максимум три очереди и 4096 символов на часть.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "/status sends every selected queue across bounded HTML messages",
    },
    {
        id: "private-group",
        category: "Команды",
        title: "Разные выборки в личном чате и группе",
        description: "Маленький личный ответ и полный групповой график.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "a small personal selection and all group queues both receive bounded answers",
    },
    {
        id: "tomorrow",
        category: "Команды",
        title: "График на завтра",
        description: "HTML и дата во всех частях.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName: "/tomorrow uses HTML mode for every personal and group part",
    },
    {
        id: "no-selection",
        category: "Команды",
        title: "В группе не выбраны очереди",
        description: "Понятная подпись без ложного пустого графика.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "a group with no selected queues receives an explicit selection message",
    },
    {
        id: "unchanged",
        category: "Изменения",
        title: "Повтор без изменений",
        description: "После успеха одинаковые данные не отправляются заново.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "unchanged source refreshes never resend an already confirmed graph",
    },
    {
        id: "extra",
        category: "Изменения",
        title: "Плановое → дополнительное",
        description: "Только изменённый сегмент с выделением.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "OFF to SURE_OFF sends only the changed span with before and after",
    },
    {
        id: "return",
        category: "Изменения",
        title: "A → B → A",
        description: "Обратное изменение не теряется из-за старой отметки.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "A to B to A produces two changes rather than suppressing the return to A",
    },
    {
        id: "new-outage",
        category: "Изменения",
        title: "Зелёный сегмент стал отключением",
        description: "Новое отключение вне окна первоначального напоминания.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "a formerly green queue reports a new segment outside the reminder window",
    },
    {
        id: "cancel",
        category: "Изменения",
        title: "Последнее отключение отменено",
        description: "Сообщается возврат к зелёному статусу.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "cancellation is sent even when there are no future outage events",
    },
    {
        id: "shift",
        category: "Изменения",
        title: "Сдвиг границ времени",
        description:
            "Показаны добавленная и отменённая части без неизменённого пересечения.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "a time shift reports its added and cancelled spans without unchanged overlap",
    },
    {
        id: "four",
        category: "Изменения",
        title: "Пакет 3 + 1",
        description: "Четыре изменившиеся очереди разбиваются на два пакета.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName: "four changed queues form batches of three and one",
    },
    {
        id: "waiting",
        category: "Очередь",
        title: "График изменился во время ожидания",
        description: "При обработке берётся актуальная разница.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "the sender refreshes a queued B and sends the latest C relative to confirmed A",
    },
    {
        id: "cancel-pending",
        category: "Очередь",
        title: "Изменение отменено до отправки",
        description:
            "Отменённый пакет не блокирует последующее настоящее изменение.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "a cancelled pending change does not block a later recurrence of that change",
    },
    {
        id: "parallel",
        category: "Очередь",
        title: "Пересекающиеся обработчики",
        description: "Одна логическая операция даёт одну внешнюю попытку.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName: "overlapping handlers share logical operation reservations",
    },
    {
        id: "waiting-expired",
        category: "Очередь",
        title: "Сегмент истёк во время ожидания",
        description:
            "Ключ операции сохраняется, прошедшая строка исключается из сообщения.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "a delayed batch keeps its identity when a changed segment expires",
    },
    {
        id: "unknown",
        category: "Сбои",
        title: "Ответ Telegram потерян",
        description:
            "База не продвигается, неопределённая попытка не повторяется.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "an unknown change does not advance the baseline or repeat automatically",
    },
    {
        id: "partial",
        category: "Сбои",
        title: "Ошибка отдельной части",
        description: "Продвигаются только полностью подтверждённые очереди.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName: "a multi-part failure commits only fully confirmed queues",
    },
    {
        id: "redis-after",
        category: "Сбои",
        title: "Ошибка записи после успеха Telegram",
        description: "Повторный обработчик не отправляет второй раз.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "a confirmed message with baseline write failure is not resent",
    },
    {
        id: "redis-before",
        category: "Сбои",
        title: "Redis недоступен до отправки",
        description:
            "Нет внешнего вызова; следующая обработка может восстановиться.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName: "a baseline read failure prevents any Telegram request",
    },
    {
        id: "rejected",
        category: "Сбои",
        title: "Явный отказ API",
        description: "Отказ отличается от неизвестного исхода.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName: "a rejected batch preserves baseline and is not retried",
    },
    {
        id: "unknown-expired",
        category: "Сбои",
        title: "Сегмент истёк после потери ответа",
        description:
            "Ход времени не создаёт новую попытку отправки; реальное изменение источника учитывается.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName: "elapsed changed segments do not retry an unknown delivery",
    },
    {
        id: "past-only-edit",
        category: "Сбои",
        title: "Правка прошлого после потери ответа",
        description:
            "Прошедшие правки не повторяют попытку; новый будущий статус отправляется.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName: "past-only source edits keep a unknown change reserved",
    },
    {
        id: "future-before-guard",
        category: "Сбои",
        title: "Новое будущее изменение перед резервом",
        description:
            "Резерв позднего участка не скрывает новый ранний переход и обратное изменение.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName: "a future edit before a reserved tail remains deliverable",
    },
    {
        id: "parallel-tail-guards",
        category: "Сбои",
        title: "Одновременные варианты прошедшего участка",
        description:
            "Разные полные графики с одной оставшейся разницей получают один допуск.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "overlapping past variants share one atomic remaining-change reservation",
    },
    {
        id: "old-receipt-guards",
        category: "Сбои",
        title: "Дополнение прежней отметки резервами",
        description:
            "Распознанная прежняя попытка защищает оставшийся участок без новой отправки.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "an exact old receipt acquires guards before later past-only edits",
    },
    {
        id: "missing-delivery-source",
        category: "Сбои",
        title: "Утрачен исходный результат попытки",
        description:
            "Ссылка без исходной записи останавливает обработку до Telegram.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName: "a missing reference source prevents an external attempt",
    },
    {
        id: "past-merge-active",
        category: "Сбои",
        title: "Прошедшие участки слились с активным",
        description:
            "Слияние прошлого не повторяет активный участок; продление в будущее отправляется.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "merging past segments into an active change does not repeat its future part",
    },
    {
        id: "prior-reservation",
        category: "Сбои",
        title: "Прежняя отметка неопределённой отправки",
        description:
            "Переход на исправленную идентичность сохраняет запрет повтора.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "prior unknown cutoff-based reservations still suppress sends",
    },
    {
        id: "prior-new-change",
        category: "Сбои",
        title: "Новое изменение перед прежним сегментом",
        description:
            "Старая отметка позднего сегмента не скрывает новое будущее изменение перед ним.",
        file: "tests/src/unit/scheduleUpdatesDelivery.test.js",
        testName:
            "a prior tail reservation does not suppress a new future change before it",
    },
    {
        id: "midnight",
        category: "Время",
        title: "Сегодня и завтра на границе года",
        description: "Разные даты и задания до полуночи.",
        file: "tests/src/unit/notificationScheduling.test.js",
        testName:
            "today and tomorrow are separate jobs with calendar dates across New Year",
    },
    {
        id: "missing-tomorrow",
        category: "Время",
        title: "Завтра не опубликовано",
        description:
            "Отсутствующее завтра не отменяет сегодняшнее планирование.",
        file: "tests/src/unit/notificationScheduling.test.js",
        testName: "a missing tomorrow table still permits today's planning",
    },
    {
        id: "group-settings",
        category: "Время",
        title: "Mute и разные настройки группы",
        description: "Групповая подписка независима от личной.",
        file: "tests/src/unit/notificationScheduling.test.js",
        testName:
            "uses one snapshot and independent personal/group queues, mute, and leads",
    },
    {
        id: "dst",
        category: "Время",
        title: "Перевод часов",
        description: "Реальное время весеннего перехода.",
        file: "tests/src/unit/notificationScheduling.test.js",
        testName:
            "uses real elapsed time through DST (2024-03-31T00:30:00Z / 04:30-05:00 / 60)",
    },
    {
        id: "dst-autumn",
        category: "Время",
        title: "Осенний переход: два реальных часа",
        description: "Настройка 120 минут учитывает фактическую длительность.",
        file: "tests/src/unit/notificationScheduling.test.js",
        testName:
            "uses real elapsed time through DST (2024-10-27T00:30:00Z / 04:30-05:00 / 120)",
    },
    {
        id: "dst-repeat",
        category: "Время",
        title: "Повторяющийся местный час",
        description: "Второе наступление не считается новым отключением.",
        file: "tests/src/unit/notificationScheduling.test.js",
        testName:
            "uses real elapsed time through DST (2024-10-27T00:45:00Z / 03:30-04:00 / 120)",
    },
    {
        id: "dst-missing",
        category: "Время",
        title: "Несуществующее местное время",
        description: "Неверное начало пропускается с записью в журнал.",
        file: "tests/src/unit/notificationScheduling.test.js",
        testName:
            "nonexistent local starts are skipped and logged once for shared queue intervals",
    },
    {
        id: "bad-data",
        category: "Данные",
        title: "Неполные выбранные ячейки",
        description: "Ошибка вместо достоверного частичного графика.",
        file: "tests/src/unit/notificationScheduling.test.js",
        testName:
            "incomplete selected cells reject the pass instead of planning a partial graph",
    },
    {
        id: "source-error",
        category: "Данные",
        title: "Источник недоступен",
        description: "Сохранённый график не подставляется как актуальный.",
        file: "tests/src/unit/notificationScheduling.test.js",
        testName:
            "source errors propagate and are not replaced with a saved snapshot",
    },
    {
        id: "partial-group",
        category: "Результаты доставки",
        title: "Частично доставленный график",
        description:
            "Часть графика доставлена, следующая отклонена; другая группа получает график.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "a partial group delivery is reported without preventing another group",
    },
    {
        id: "unavailable-group",
        category: "Результаты доставки",
        title: "Группа недоступна",
        description:
            "Личный ответ и следующая группа не зависят от отказа первой.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "an unavailable group does not hide delivery to the personal chat and the next group",
    },
    {
        id: "unknown-group",
        category: "Результаты доставки",
        title: "Неизвестный результат группы",
        description: "Потеря ответа не приводит к повторной отправке графика.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "an unknown group outcome is reported without retrying its graph",
    },
    {
        id: "personal-timeout",
        category: "Результаты доставки",
        title: "Потеря личного ответа",
        description:
            "Групповой график отправляется независимо; личный график не повторяется.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "a personal timeout does not cancel independent group delivery or resend the personal graph",
    },
    {
        id: "group-rate-limit",
        category: "Результаты доставки",
        title: "Ограничение Telegram в группе",
        description:
            "retry_after сохранён; следующие группы и служебный ответ не отправляются.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "flood control stops later groups and retains retry_after without an immediate notice",
    },
    {
        id: "personal-rate-limit",
        category: "Результаты доставки",
        title: "Ограничение Telegram в личном чате",
        description: "После 429 отправка в группы не начинается.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "personal flood control prevents all group calls in this request",
    },
    {
        id: "group-preparation",
        category: "Результаты доставки",
        title: "График группы не подготовлен",
        description: "Ошибка подготовки одной группы не прерывает следующую.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "failure to prepare one group leaves the next group deliverable",
    },
    {
        id: "groups-discovery",
        category: "Результаты доставки",
        title: "Список групп недоступен",
        description: "Успешный личный ответ сохраняется в результате.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "failure to discover groups preserves the personal receipt and reports an unstarted fanout",
    },
    {
        id: "notice-lost",
        category: "Результаты доставки",
        title: "Потеря служебного ответа",
        description:
            "Сообщение о результате также учитывается; повторной попытки нет.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "failure of the delivery notice is recorded without another error response",
    },
    {
        id: "callback-partial",
        category: "Результаты доставки",
        title: "Частичный ответ из меню",
        description:
            "Подтверждение успеха не выдаётся после неполной отправки.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "the callback reports partial delivery instead of confirming success",
    },
    {
        id: "callback-preparation",
        category: "Результаты доставки",
        title: "Данные группы из меню недоступны",
        description:
            "Ошибка чтения очередей получает результат до отправки графика.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "the callback records failure to load group queues before any group send",
    },
    {
        id: "menu-close-failure",
        category: "Результаты доставки",
        title: "Сбой закрытия меню после доставки",
        description:
            "График и сводка сохраняют успех; новое меню не создаётся.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName: "a menu close failure preserves a sent schedule result",
    },
    {
        id: "menu-close-partial",
        category: "Результаты доставки",
        title: "Сбой меню после неполного графика",
        description:
            "Частичный результат графика сохраняется и описывается в сводке.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName: "a menu close failure preserves a partial schedule result",
    },
    {
        id: "menu-open-failure",
        category: "Результаты доставки",
        title: "Сбой повторного открытия меню",
        description: "Подтверждения графика и сводки не теряются.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "a menu reopen failure preserves both confirmed delivery receipts",
    },
    {
        id: "menu-close-rate-limit",
        category: "Результаты доставки",
        title: "Ограничение при закрытии меню",
        description:
            "retry_after сохранён; сводка и новое меню не отправляются.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "a rate limit during menu close preserves delivery and stops later calls",
    },
    {
        id: "menu-open-rate-limit",
        category: "Результаты доставки",
        title: "Ограничение при открытии меню",
        description: "График и сводка доставлены; повтор меню не создаётся.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "a rate limit during menu open preserves delivery and stops later calls",
    },
    {
        id: "callback-notice-unknown",
        category: "Результаты доставки",
        title: "Потеря сводки из меню",
        description:
            "График подтверждён; неизвестная сводка не повторяется и новое меню не открывается.",
        file: "tests/src/unit/statusTelegramDelivery.test.js",
        testName:
            "an unknown callback notice is not repeated and prevents reopening the menu",
    },
    {
        id: "queued-mute",
        category: "Актуальность задания",
        title: "Mute после постановки",
        description:
            "Текущая настройка отменяет ожидающее напоминание без резервирования.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "a queued personal reminder skips a muted recipient without reserving delivery",
    },
    {
        id: "queued-unsubscribe",
        category: "Актуальность задания",
        title: "Отписка после постановки",
        description:
            "Отключённая подписка проверяется в PostgreSQL перед доставкой.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "a queued personal reminder skips a unsubscribed recipient without reserving delivery",
    },
    {
        id: "queued-resume",
        category: "Актуальность задания",
        title: "Включение подписки в открытом окне",
        description:
            "Пропущенное до резервирования событие остаётся доступным.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "restoring a subscription inside the window leaves the skipped event deliverable",
    },
    {
        id: "queued-selection",
        category: "Актуальность задания",
        title: "Очереди изменены во время ожидания",
        description:
            "Из старого пакета отправляются только сохранившиеся в текущем выборе очереди.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "only queues still selected at processing are included in an old batch",
    },
    {
        id: "queued-lead",
        category: "Актуальность задания",
        title: "Новое время напоминания",
        description:
            "Сокращённое окно откладывает событие до нового допустимого момента.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "the current lead can postpone a queued reminder until its new window opens",
    },
    {
        id: "queued-settings-race",
        category: "Актуальность задания",
        title: "Mute во время чтения Redis",
        description:
            "Последняя проверка настроек выполняется до резервирования.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "a mute change during Redis reads is checked again before reservation",
    },
    {
        id: "queued-group-settings",
        category: "Актуальность задания",
        title: "Текущие настройки группы",
        description:
            "Личный mute не наследуется группой; используется текущая привязка.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "a group uses its current link and settings without inheriting personal mute",
    },
    {
        id: "queued-parent-unsubscribe",
        category: "Актуальность задания",
        title: "Отключение связанной подписки",
        description:
            "Применяются те же условия участия группы, что и у планировщика.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "an unsubscribed linked account blocks its queued group reminder",
    },
    {
        id: "queued-settings-error",
        category: "Актуальность задания",
        title: "Ошибка чтения настроек",
        description:
            "Ожидаемая ошибка передаётся выше; старые поля задания не разрешают отправку.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "a database settings error fails closed instead of using job settings",
    },
    {
        id: "queued-read-expiry",
        category: "Актуальность задания",
        title: "Окно истекло во время чтения",
        description:
            "Проверка времени после Redis не создаёт отметку доставки.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "a reminder that expires during a Redis read is not reserved or sent",
    },
    {
        id: "queued-reserve-expiry",
        category: "Актуальность задания",
        title: "Окно истекло при резервировании",
        description:
            "Telegram не вызывается; сохранён известный отказ до внешней попытки.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "a reminder that expires during reservation is recorded as unsent preflight work",
    },
    {
        id: "queued-partial-expiry",
        category: "Актуальность задания",
        title: "Одна очередь пакета просрочена",
        description:
            "Другая очередь остаётся допустимой и получает напоминание.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "expiration of one reserved queue does not discard another valid queue in the batch",
    },
    {
        id: "queued-change-tail",
        category: "Актуальность задания",
        title: "Изменение осталось актуальным частично",
        description:
            "После Redis отображаются только ещё не завершившиеся сегменты.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "a reserved change renders only the segments still remaining after Redis waits",
    },
    {
        id: "queued-change-expired",
        category: "Актуальность задания",
        title: "Изменение полностью истекло",
        description:
            "Прошедшие изменения не отправляются и не подтверждают график.",
        file: "tests/src/unit/notificationJobValidity.test.js",
        testName:
            "a fully expired change is not sent and does not advance its confirmed graph",
    },
    {
        id: "retry-source",
        category: "Повторы подготовки",
        title: "Источник восстановился",
        description: "После тайм-аута источник читается заново; отправка одна.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName:
            "preparation retry recovers a source timeout before any reservation",
    },
    {
        id: "retry-database",
        category: "Повторы подготовки",
        title: "Настройки снова доступны",
        description: "Временный сбой PostgreSQL до границы допускает повтор.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName: "preparation retry recovers a database connection failure",
    },
    {
        id: "retry-redis-read",
        category: "Повторы подготовки",
        title: "Чтение Redis восстановилось",
        description: "Повтор после сбоя чтения не создаёт лишнюю отправку.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName: "preparation retry recovers a redis connection failure",
    },
    {
        id: "retry-exhausted",
        category: "Повторы подготовки",
        title: "Лимит трёх попыток",
        description:
            "Паузы 5 и 15 секунд; failed ID сохраняет исчерпанный бюджет.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName:
            "preparation retry stops after three attempts and retains the failed ID",
    },
    {
        id: "retry-mute",
        category: "Повторы подготовки",
        title: "Mute во время ожидания",
        description:
            "Новая попытка читает текущие настройки и пропускает отправку.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName: "preparation retry rechecks the current mute setting",
    },
    {
        id: "retry-fresh-interval",
        category: "Повторы подготовки",
        title: "Интервал изменился во время ожидания",
        description:
            "Повтор отправляет свежий интервал, сохраняя один вызов Telegram.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName:
            "preparation retry renders a fresh interval instead of the queued one",
    },
    {
        id: "retry-expired",
        category: "Повторы подготовки",
        title: "Окно истекло во время повтора",
        description:
            "После ожидания просроченное напоминание не резервируется.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName:
            "preparation retry skips a reminder whose window expired during backoff",
    },
    {
        id: "retry-unknown-send",
        category: "Повторы подготовки",
        title: "Неизвестный результат Telegram",
        description: "Тайм-аут отправки закрывает автоматические повторы.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName: "preparation retry never repeats an unknown Telegram attempt",
    },
    {
        id: "retry-reservation-unknown",
        category: "Повторы подготовки",
        title: "Потерян ответ резервирования",
        description: "Состояние sending сохраняется; повтор задания запрещён.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName:
            "preparation retry stops when a reservation acknowledgement is lost",
    },
    {
        id: "retry-checkpoint-unknown",
        category: "Повторы подготовки",
        title: "Потерян ответ записи границы",
        description:
            "При неоднозначной записи маркера новая попытка не запускается.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName:
            "preparation retry stops when the checkpoint acknowledgement is lost",
    },
    {
        id: "retry-reloaded",
        category: "Повторы подготовки",
        title: "Повторная загрузка задания",
        description:
            "Сохранённая граница запрещает новую отправку даже без записи доставки.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName:
            "preparation retry preserves the closed boundary after job reload",
    },
    {
        id: "retry-checkpoint-expired",
        category: "Повторы подготовки",
        title: "Время истекло при записи границы",
        description:
            "После записи маркера проверка времени не допускает просроченную операцию.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName:
            "preparation retry rechecks time after persisting the checkpoint",
    },
    {
        id: "retry-final-settings",
        category: "Повторы подготовки",
        title: "Ошибка после закрытия повторов",
        description:
            "Сбой последней проверки настроек завершает задание без отправки.",
        file: "tests/src/unit/notificationPreparationRetry.test.js",
        testName:
            "preparation retry stops on the final settings read after checkpoint",
    },
    {
        id: "telegram-429-recovered",
        category: "Повторы Telegram",
        title: "Telegram разрешил повтор",
        description:
            "Отклонённая часть отправляется после retry_after и подтверждает график.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram 429 retries the rejected part after retry_after and confirms its graph",
    },
    {
        id: "telegram-429-budget",
        category: "Повторы Telegram",
        title: "Бюджет трёх отправок",
        description:
            "После третьего 429 повтор части и повторная загрузка задания закрыты.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram 429 has at most three external attempts and cannot reopen the Bull job",
    },
    {
        id: "telegram-429-muted",
        category: "Повторы Telegram",
        title: "Mute во время паузы",
        description: "Текущая настройка адресата отменяет повтор после 429.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram 429 cancels its repeat if the current recipient was muted",
    },
    {
        id: "telegram-429-changed",
        category: "Повторы Telegram",
        title: "График изменился",
        description:
            "План изменился за время retry_after; старый текст не отправляется.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName: "Telegram 429 cancels its repeat if the source graph changed",
    },
    {
        id: "telegram-429-expired",
        category: "Повторы Telegram",
        title: "Пауза выходит за окно",
        description:
            "Неактуальный после retry_after интервал не получает повтор.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram 429 does not wait for a retry beyond the notification window",
    },
    {
        id: "telegram-429-source-failed",
        category: "Повторы Telegram",
        title: "Источник недоступен после паузы",
        description:
            "Ошибка свежего чтения сохраняет закрытую границу обработки.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram 429 keeps the closed boundary after a fresh source read fails",
    },
    {
        id: "telegram-429-state-changed",
        category: "Повторы Telegram",
        title: "Обнаружен неизвестный исход",
        description:
            "Полученное состояние unknown не перезаписывается и не повторяется.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram 429 never overwrites an unknown state observed during the wait",
    },
    {
        id: "telegram-429-invalid-delay",
        category: "Повторы Telegram",
        title: "Некорректный retry_after",
        description:
            "Нулевое ожидание не разрешает немедленную повторную отправку.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram 429 does not retry an invalid or unrepresentable retry_after: 0",
    },
    {
        id: "telegram-503-terminal",
        category: "Повторы Telegram",
        title: "503 без автоматического повтора",
        description:
            "Подтверждённый 503 остаётся вне принятой политики повторов 429.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName: "Telegram explicit 503 is not an automatic send retry",
    },
    {
        id: "telegram-timeout-terminal",
        category: "Повторы Telegram",
        title: "Тайм-аут отправки",
        description:
            "Неизвестный результат сохраняется; внешняя попытка не повторяется.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram timeout remains unknown and never receives an automatic external retry",
    },
    {
        id: "telegram-429-multipart",
        category: "Повторы Telegram",
        title: "Доставленная часть сохранена",
        description:
            "Повтор второй части после 429 не отправляет первую ещё раз.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram multipart retry leaves the already sent prefix untouched",
    },
    {
        id: "telegram-429-stopped-tail",
        category: "Повторы Telegram",
        title: "Остаток пакета остановлен",
        description:
            "После исчерпания 429 оставшиеся части отмечены skipped с нулём попыток.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram exhausted 429 stops later parts without claiming they were attempted",
    },
    {
        id: "telegram-window-stopped-tail",
        category: "Повторы Telegram",
        title: "Окно закрылось после части",
        description:
            "Доставленная часть сохранена; просроченный остаток не отправляется.",
        file: "tests/src/unit/notificationTelegramRetry.test.js",
        testName:
            "Telegram multipart delivery skips the tail when its window closes after a sent part",
    },
    {
        id: "stand-overlap",
        category: "Стенд",
        title: "Одновременный запуск сценариев",
        description:
            "Два запроса с перекрывающимся чтением тела запускают ровно один прогон.",
        file: "tests/src/unit/devStandServer.test.js",
        testName: "concurrent request bodies start only one stand run",
    },
]);
