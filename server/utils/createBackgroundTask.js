/**
 * Одна выполняющаяся операция на зарегистрированную фоновую задачу.
 * Повторный вызов ожидает текущую операцию, не добавляя новый проход.
 * @param {string} name
 * @param {(...args: any[]) => unknown} handler
 * @returns {(...args: any[]) => Promise<unknown>}
 */
export function createBackgroundTask(name, handler) {
    let pending = null;

    return (...args) => {
        if (!pending) {
            pending = Promise.resolve()
                .then(() => handler(...args))
                .catch((error) => {
                    console.error(
                        `Фоновая задача ${name} завершилась с ошибкой`,
                        error,
                    );
                })
                .finally(() => {
                    pending = null;
                });
        }

        return pending;
    };
}
