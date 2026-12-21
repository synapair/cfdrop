// Applies the saved or system theme before the first paint to avoid a flash.
// Kept as a separate file because the packaged app's Content Security Policy forbids inline scripts.
(() => {
  try {
    const pref = localStorage.getItem("cfdrop-theme");
    const system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.dataset.theme = pref === "light" || pref === "dark" ? pref : system;
  } catch {
    document.documentElement.dataset.theme = "light";
  }
})();
