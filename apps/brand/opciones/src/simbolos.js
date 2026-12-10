// Símbolos de las tres identidades, dibujados a mano en una grilla de 48 x 48.
// fg: tinta principal; ac: acento (en una tinta, ac = fg).
window.SIMBOLOS = {
  checkR: (
    fg,
    ac,
  ) => `<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12.5 40V8.5h11.5a8.75 8.75 0 0 1 0 17.5H12.5" stroke="${fg}" stroke-width="6.5"/>
    <path d="M20 26l7.5 11.5L42 14" stroke="${ac}" stroke-width="6.5"/></svg>`,
  silbato: (fg, ac) => `<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
    <circle cx="19" cy="29" r="13.5" fill="${fg}"/>
    <rect x="17" y="13.5" width="27" height="11" rx="3.5" fill="${fg}"/>
    <rect x="30" y="10" width="6" height="5" rx="1.5" fill="${fg}"/>
    <circle cx="19" cy="29" r="5" fill="${ac}"/></svg>`,
  pista: (fg, ac) => `<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" fill="none">
    <rect x="4.5" y="11" width="39" height="26" rx="13" stroke="${fg}" stroke-width="6"/>
    <circle cx="34" cy="11" r="6.5" fill="${ac}"/></svg>`,
}
