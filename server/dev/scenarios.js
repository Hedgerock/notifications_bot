export const scenarios = Object.freeze([
    {
        "id": "mobile",
        "category": "Внешний вид",
        "title": "Три очереди со скриншота",
        "description": "Подробный и компактный форматы на одинаковых интервалах.",
        "file": "tests/src/unit/standPreviews.test.js",
        "testName": "mobile reference preserves all intervals"
    },
    {
        "id": "one",
        "category": "Внешний вид",
        "title": "Одна очередь",
        "description": "Короткий график без лишнего заголовка интервала.",
        "file": "tests/src/unit/standPreviews.test.js",
        "testName": "single queue preview"
    },
    {
        "id": "green",
        "category": "Внешний вид",
        "title": "Только зелёные интервалы",
        "description": "Наличие питания сохраняется в сообщении.",
        "file": "tests/src/unit/standPreviews.test.js",
        "testName": "green schedule preview"
    },
    {
        "id": "empty",
        "category": "Внешний вид",
        "title": "Пустой оставшийся график",
        "description": "Явная подпись вместо пустого сообщения.",
        "file": "tests/src/unit/standPreviews.test.js",
        "testName": "empty remaining schedule preview"
    },
    {
        "id": "time-alignment",
        "category": "Внешний вид",
        "title": "Выравнивание времени",
        "description": "Одинаковая ширина диапазонов с цифрами 0 и 1 в обоих форматах.",
        "file": "tests/src/unit/standPreviews.test.js",
        "testName": "time alignment preview preserves narrow and wide digits"
    },
    {
        "id": "all-queues",
        "category": "Команды",
        "title": "Все 12 очередей",
        "description": "По 48 строк: максимум три очереди и 4096 символов на часть.",
        "file": "tests/src/unit/statusTelegramDelivery.test.js",
        "testName": "/status sends every selected queue across bounded HTML messages"
    },
    {
        "id": "private-group",
        "category": "Команды",
        "title": "Разные выборки в личном чате и группе",
        "description": "Маленький личный ответ и полный групповой график.",
        "file": "tests/src/unit/statusTelegramDelivery.test.js",
        "testName": "a small personal selection and all group queues both receive bounded answers"
    },
    {
        "id": "tomorrow",
        "category": "Команды",
        "title": "График на завтра",
        "description": "HTML и дата во всех частях.",
        "file": "tests/src/unit/statusTelegramDelivery.test.js",
        "testName": "/tomorrow uses HTML mode for every personal and group part"
    },
    {
        "id": "no-selection",
        "category": "Команды",
        "title": "В группе не выбраны очереди",
        "description": "Понятная подпись без ложного пустого графика.",
        "file": "tests/src/unit/statusTelegramDelivery.test.js",
        "testName": "a group with no selected queues receives an explicit selection message"
    },
    {
        "id": "unchanged",
        "category": "Изменения",
        "title": "Повтор без изменений",
        "description": "После успеха одинаковые данные не отправляются заново.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "unchanged source refreshes never resend an already confirmed graph"
    },
    {
        "id": "extra",
        "category": "Изменения",
        "title": "Плановое → дополнительное",
        "description": "Только изменённый сегмент с выделением.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "OFF to SURE_OFF sends only the changed span with before and after"
    },
    {
        "id": "return",
        "category": "Изменения",
        "title": "A → B → A",
        "description": "Обратное изменение не теряется из-за старой отметки.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "A to B to A produces two changes rather than suppressing the return to A"
    },
    {
        "id": "new-outage",
        "category": "Изменения",
        "title": "Зелёный сегмент стал отключением",
        "description": "Новое отключение вне окна первоначального напоминания.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a formerly green queue reports a new segment outside the reminder window"
    },
    {
        "id": "cancel",
        "category": "Изменения",
        "title": "Последнее отключение отменено",
        "description": "Сообщается возврат к зелёному статусу.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "cancellation is sent even when there are no future outage events"
    },
    {
        "id": "shift",
        "category": "Изменения",
        "title": "Сдвиг границ времени",
        "description": "Показаны добавленная и отменённая части без неизменённого пересечения.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a time shift reports its added and cancelled spans without unchanged overlap"
    },
    {
        "id": "four",
        "category": "Изменения",
        "title": "Пакет 3 + 1",
        "description": "Четыре изменившиеся очереди разбиваются на два пакета.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "four changed queues form batches of three and one"
    },
    {
        "id": "waiting",
        "category": "Очередь",
        "title": "График изменился во время ожидания",
        "description": "При обработке берётся актуальная разница.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "the sender refreshes a queued B and sends the latest C relative to confirmed A"
    },
    {
        "id": "cancel-pending",
        "category": "Очередь",
        "title": "Изменение отменено до отправки",
        "description": "Отменённый пакет не блокирует последующее настоящее изменение.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a cancelled pending change does not block a later recurrence of that change"
    },
    {
        "id": "parallel",
        "category": "Очередь",
        "title": "Пересекающиеся обработчики",
        "description": "Одна логическая операция даёт одну внешнюю попытку.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "overlapping handlers share logical operation reservations"
    },
    {
        "id": "waiting-expired",
        "category": "Очередь",
        "title": "Сегмент истёк во время ожидания",
        "description": "Ключ операции сохраняется, прошедшая строка исключается из сообщения.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a delayed batch keeps its identity when a changed segment expires"
    },
    {
        "id": "unknown",
        "category": "Сбои",
        "title": "Ответ Telegram потерян",
        "description": "База не продвигается, неопределённая попытка не повторяется.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "an unknown change does not advance the baseline or repeat automatically"
    },
    {
        "id": "partial",
        "category": "Сбои",
        "title": "Ошибка отдельной части",
        "description": "Продвигаются только полностью подтверждённые очереди.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a multi-part failure commits only fully confirmed queues"
    },
    {
        "id": "redis-after",
        "category": "Сбои",
        "title": "Ошибка записи после успеха Telegram",
        "description": "Повторный обработчик не отправляет второй раз.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a confirmed message with baseline write failure is not resent"
    },
    {
        "id": "redis-before",
        "category": "Сбои",
        "title": "Redis недоступен до отправки",
        "description": "Нет внешнего вызова; следующая обработка может восстановиться.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a baseline read failure prevents any Telegram request"
    },
    {
        "id": "rejected",
        "category": "Сбои",
        "title": "Явный отказ API",
        "description": "Отказ отличается от неизвестного исхода.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a rejected batch preserves baseline and is not retried"
    },
    {
        "id": "unknown-expired",
        "category": "Сбои",
        "title": "Сегмент истёк после потери ответа",
        "description": "Ход времени не создаёт новую попытку отправки; реальное изменение источника учитывается.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "elapsed changed segments do not retry an unknown delivery"
    },
    {
        "id": "past-only-edit",
        "category": "Сбои",
        "title": "Правка прошлого после потери ответа",
        "description": "Прошедшие правки не повторяют попытку; новый будущий статус отправляется.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "past-only source edits keep a unknown change reserved"
    },
    {
        "id": "future-before-guard",
        "category": "Сбои",
        "title": "Новое будущее изменение перед резервом",
        "description": "Резерв позднего участка не скрывает новый ранний переход и обратное изменение.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a future edit before a reserved tail remains deliverable"
    },
    {
        "id": "parallel-tail-guards",
        "category": "Сбои",
        "title": "Одновременные варианты прошедшего участка",
        "description": "Разные полные графики с одной оставшейся разницей получают один допуск.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "overlapping past variants share one atomic remaining-change reservation"
    },
    {
        "id": "old-receipt-guards",
        "category": "Сбои",
        "title": "Дополнение прежней отметки резервами",
        "description": "Распознанная прежняя попытка защищает оставшийся участок без новой отправки.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "an exact old receipt acquires guards before later past-only edits"
    },
    {
        "id": "missing-delivery-source",
        "category": "Сбои",
        "title": "Утрачен исходный результат попытки",
        "description": "Ссылка без исходной записи останавливает обработку до Telegram.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a missing reference source prevents an external attempt"
    },
    {
        "id": "past-merge-active",
        "category": "Сбои",
        "title": "Прошедшие участки слились с активным",
        "description": "Слияние прошлого не повторяет активный участок; продление в будущее отправляется.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "merging past segments into an active change does not repeat its future part"
    },
    {
        "id": "prior-reservation",
        "category": "Сбои",
        "title": "Прежняя отметка неопределённой отправки",
        "description": "Переход на исправленную идентичность сохраняет запрет повтора.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "prior unknown cutoff-based reservations still suppress sends"
    },
    {
        "id": "prior-new-change",
        "category": "Сбои",
        "title": "Новое изменение перед прежним сегментом",
        "description": "Старая отметка позднего сегмента не скрывает новое будущее изменение перед ним.",
        "file": "tests/src/unit/scheduleUpdatesDelivery.test.js",
        "testName": "a prior tail reservation does not suppress a new future change before it"
    },
    {
        "id": "midnight",
        "category": "Время",
        "title": "Сегодня и завтра на границе года",
        "description": "Разные даты и задания до полуночи.",
        "file": "tests/src/unit/notificationScheduling.test.js",
        "testName": "today and tomorrow are separate jobs with calendar dates across New Year"
    },
    {
        "id": "missing-tomorrow",
        "category": "Время",
        "title": "Завтра не опубликовано",
        "description": "Отсутствующее завтра не отменяет сегодняшнее планирование.",
        "file": "tests/src/unit/notificationScheduling.test.js",
        "testName": "a missing tomorrow table still permits today's planning"
    },
    {
        "id": "group-settings",
        "category": "Время",
        "title": "Mute и разные настройки группы",
        "description": "Групповая подписка независима от личной.",
        "file": "tests/src/unit/notificationScheduling.test.js",
        "testName": "uses one snapshot and independent personal/group queues, mute, and leads"
    },
    {
        "id": "dst",
        "category": "Время",
        "title": "Перевод часов",
        "description": "Реальное время весеннего перехода.",
        "file": "tests/src/unit/notificationScheduling.test.js",
        "testName": "uses real elapsed time through DST (2024-03-31T00:30:00Z / 04:30-05:00 / 60)"
    },
    {
        "id": "dst-autumn",
        "category": "Время",
        "title": "Осенний переход: два реальных часа",
        "description": "Настройка 120 минут учитывает фактическую длительность.",
        "file": "tests/src/unit/notificationScheduling.test.js",
        "testName": "uses real elapsed time through DST (2024-10-27T00:30:00Z / 04:30-05:00 / 120)"
    },
    {
        "id": "dst-repeat",
        "category": "Время",
        "title": "Повторяющийся местный час",
        "description": "Второе наступление не считается новым отключением.",
        "file": "tests/src/unit/notificationScheduling.test.js",
        "testName": "uses real elapsed time through DST (2024-10-27T00:45:00Z / 03:30-04:00 / 120)"
    },
    {
        "id": "dst-missing",
        "category": "Время",
        "title": "Несуществующее местное время",
        "description": "Неверное начало пропускается с записью в журнал.",
        "file": "tests/src/unit/notificationScheduling.test.js",
        "testName": "nonexistent local starts are skipped and logged once for shared queue intervals"
    },
    {
        "id": "bad-data",
        "category": "Данные",
        "title": "Неполные выбранные ячейки",
        "description": "Ошибка вместо достоверного частичного графика.",
        "file": "tests/src/unit/notificationScheduling.test.js",
        "testName": "incomplete selected cells reject the pass instead of planning a partial graph"
    },
    {
        "id": "source-error",
        "category": "Данные",
        "title": "Источник недоступен",
        "description": "Сохранённый график не подставляется как актуальный.",
        "file": "tests/src/unit/notificationScheduling.test.js",
        "testName": "source errors propagate and are not replaced with a saved snapshot"
    },
    {
        "id": "stand-overlap",
        "category": "Стенд",
        "title": "Одновременный запуск сценариев",
        "description": "Два запроса с перекрывающимся чтением тела запускают ровно один прогон.",
        "file": "tests/src/unit/devStandServer.test.js",
        "testName": "concurrent request bodies start only one stand run"
    }
]);
