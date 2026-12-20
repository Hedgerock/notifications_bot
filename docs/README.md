# Внутренняя документация

- [Стиль JavaScript и порядок импортов](code-style.md).
- [Сбор графиков: контракт и проверки](scraping.md).
- [Время и выбор интервалов](time-and-intervals.md).
- [Группировка интервалов отключений](outage-grouping.md).
- [Окна планирования уведомлений](notification-planning.md).
- [Подтверждённый график и уведомления об изменениях](notification-identity.md).
- [Допуск ожидающего уведомления](notification-admission.md).
- [Ограниченные повторы подготовки уведомления](notification-retries.md).
- [Сообщения Telegram: формат, части и лимит](telegram-messages.md).
- [Результаты доставки графика](telegram-delivery.md).
- [Локальный стенд уведомлений](dev-stand.md).
- [Актуальность графика, очередей и веб-страницы](cache-freshness.md).
- [Сборка контейнера и зависимости](container-build.md).
- [Фоновые задачи и ошибки Telegram-обработчиков](background-execution.md).
- [План стабилизации](roadmap.md).
- [Основания, порядок этапов и критерии приёмки](stabilization-plan.md).
- Архитектурные решения:
  - [ADR-0001: Владение браузером при сборе графика](adr/0001-browser-lifecycle.md).
  - [ADR-0002: Последний успешный снимок без автоматического использования](adr/0002-last-successful-snapshot.md).
  - [ADR-0003: Общая выполняющаяся операция получения графика](adr/0003-shared-schedule-request.md).
  - [ADR-0004: Время графика и выбор интервалов](adr/0004-schedule-time-and-intervals.md).
  - [ADR-0005: Актуальность исходного графика и производных кешей](adr/0005-schedule-cache-freshness.md).
  - [ADR-0006: Версия pnpm и скрипты сборки зависимостей](adr/0006-pinned-package-manager-and-build-policy.md).
  - [ADR-0007: Границы ошибок фоновых задач и Telegram-обработчиков](adr/0007-background-execution-boundaries.md).
  - [ADR-0008: Непрерывные группы отключений и неполные ячейки](adr/0008-contiguous-outage-groups.md).
  - [ADR-0009: Окна планирования по дате графика и фактическому времени](adr/0009-notification-planning-windows.md).
  - [ADR-0010: Идентичность событий и запрет повтора неопределённой отправки](adr/0010-notification-event-identity.md).
  - [ADR-0011: Изменения подтверждённого графика и сообщения до трёх очередей](adr/0011-schedule-changes-and-telegram-parts.md).
  - [ADR-0012: Компактные сообщения и локальный стенд сценариев](adr/0012-compact-messages-and-development-stand.md).
  - [ADR-0013: Резервирование оставшихся сегментов уведомления](adr/0013-remaining-change-reservations.md).
  - [ADR-0014: Результаты доставки графика по адресатам и частям](adr/0014-command-delivery-results.md).
  - [ADR-0015: Темы стенда и границы результатов сценария](adr/0015-stand-themes-and-result-labels.md).
  - [ADR-0016: Допуск ожидающего уведомления по текущим настройкам и времени](adr/0016-queued-notification-admission.md).
  - [ADR-0017: Единый стиль JavaScript и проверка импортов](adr/0017-code-style-and-import-order.md).
  - [ADR-0018: Читаемые блоки управления и отдельные файлы Redis Lua](adr/0018-readable-control-flow-and-lua-assets.md).
  - [ADR-0019: Ограниченные повторы подготовки и граница резервирования](adr/0019-bounded-notification-preparation-retries.md).

Публичная инструкция по запуску находится в [README проекта](../README.md).
