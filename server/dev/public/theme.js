(() => {
    const storageKey = "notifications-stand-theme";
    const valid = (value) => ["system", "light", "dark"].includes(value);
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    let preference = "system";

    try {
        const saved = localStorage.getItem(storageKey);

        if (valid(saved)) {
            preference = saved;
        }
    } catch {}

    const apply = () => {
        document.documentElement.dataset.theme =
            preference === "system"
                ? system.matches
                    ? "dark"
                    : "light"
                : preference;
    };

    apply();
    system.addEventListener("change", () => {
        if (preference === "system") {
            apply();
        }
    });

    document.addEventListener("DOMContentLoaded", () => {
        const picker = document.getElementById("theme");

        picker.value = preference;
        picker.addEventListener("change", () => {
            if (!valid(picker.value)) {
                return;
            }

            preference = picker.value;
            apply();

            try {
                localStorage.setItem(storageKey, preference);
            } catch {}
        });
    });
})();
