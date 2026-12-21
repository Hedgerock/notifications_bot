(() => {
    const storageKey = "notifications.schedule.theme";
    const valid = (value) => ["system", "light", "dark"].includes(value);
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    let preference = "system";

    try {
        const saved = localStorage.getItem(storageKey);

        if (valid(saved)) {
            preference = saved;
        }
    } catch {
        // The system preference still works when storage is disabled.
    }

    function applyTheme() {
        const resolved =
            preference === "system"
                ? system.matches
                    ? "dark"
                    : "light"
                : preference;

        document.documentElement.dataset.theme = resolved;
        document.documentElement.style.colorScheme = resolved;
    }

    applyTheme();
    system.addEventListener("change", () => {
        if (preference === "system") {
            applyTheme();
        }
    });

    document.addEventListener(
        "DOMContentLoaded",
        () => {
            const picker = document.getElementById("page-theme");

            picker.value = preference;
            picker.addEventListener("change", () => {
                if (!valid(picker.value)) {
                    return;
                }

                preference = picker.value;
                applyTheme();

                try {
                    localStorage.setItem(storageKey, preference);
                } catch {
                    // Manual switching remains available for this page.
                }
            });
        },
        { once: true },
    );
})();
