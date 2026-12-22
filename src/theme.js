// Runs before first paint (inlined in <head> by src/Document.tsx) so a saved
// light theme never flashes the default black canvas. Dark is the default.
try {
  if (localStorage.getItem("acw-theme") === "light") {
    document.documentElement.classList.add("light-mode");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", "#ffffff");
  }
} catch {
  // Storage can be unavailable (private mode); dark remains the default.
}
