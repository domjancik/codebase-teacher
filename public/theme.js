// Apply the saved override before the first paint, even on a slow startup.
try {
  const theme = localStorage.getItem("teacher.theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {
  // The CSS system preference works without browser storage.
}
