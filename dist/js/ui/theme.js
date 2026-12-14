// Faz 6: tema uygulama ve de?i?tirme.
function temaUygula(karanlik) {
  document.body.classList.toggle("dark-mode", karanlik);
  const buton = document.getElementById("themeToggle");
  if (buton) {
    buton.innerHTML = karanlik
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"></path></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5 8.5 8.5 0 1 0 20.5 15.5Z"></path></svg>';
    buton.setAttribute("aria-label", karanlik ? "Açık temaya geç" : "Koyu temaya geç");
    buton.title = karanlik ? "Açık temaya geç" : "Koyu temaya geç";
  }
  try { localStorage.setItem("exor-theme", karanlik ? "dark" : "light"); } catch (e) {}
}

function temaDegistir() {
  temaUygula(!document.body.classList.contains("dark-mode"));
}
export { temaUygula, temaDegistir };
