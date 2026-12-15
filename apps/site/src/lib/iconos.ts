// Íconos de la app (los atributos de extra van primero: el primero repetido es el que vale) (trazo 2, 24 x 24, estilo Lucide), para las pantallas construidas en código.
const svg = (d: string, extra = "") =>
  `<svg${extra} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`

export const ic = {
  mic: svg('<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5"/>'),
  campana: svg(
    '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    ' fill="currentColor"',
  ),
  abajo: svg('<path d="m6 9 6 6 6-6"/>'),
  atras: svg('<path d="M19 12H5M12 19l-7-7 7-7"/>'),
  ojoNo: svg(
    '<path d="M9.9 4.2A10 10 0 0 1 12 4c7 0 10 8 10 8a13 13 0 0 1-1.7 2.7M6.6 6.6A13 13 0 0 0 2 12s3 8 10 8a10 10 0 0 0 5.4-1.6M2 2l20 20M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  ),
  ojo: svg('<path d="M2 12s3-8 10-8 10 8 10 8-3 8-10 8-10-8-10-8Z"/><circle cx="12" cy="12" r="3"/>'),
  casa: svg('<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>', ' fill="currentColor" stroke="none"'),
  clientes: svg(
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  ),
  mensajes: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
  biblioteca: svg('<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>'),
  check: svg('<path class="check" pathLength="30" d="M5 12.5l4.5 4.5L19 7.5"/>', ' stroke-width="3"'),
  invitar: svg(
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
  ),
  deshacer: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
  tendencia: svg('<path d="m3 17 6-6 4 4 8-8M14 7h7v7"/>'),
  alerta: svg(
    '<path d="m10.3 3.9-8.2 14A2 2 0 0 0 3.8 21h16.4a2 2 0 0 0 1.7-3.1l-8.2-14a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  ),
  lapiz: svg('<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>'),
  enviar: svg('<path d="M12 19V5M5 12l7-7 7 7"/>'),
  bateria: svg(
    '<rect x="7" y="3" width="10" height="19" rx="2" fill="currentColor"/><path d="M10 1h4"/>',
    ' stroke-width="1.5"',
  ),
  pesa: svg('<path d="m6.5 6.5 11 11M21 21l-1-1M3 3l1 1M18 22l4-4M2 6l4-4M3 10l7-7M14 21l7-7"/>'),
  cubiertos: svg(
    '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
  ),
  progreso: svg('<path d="m2 17 5-6 4 3 5-6 6 5"/>'),
  llama: svg(
    '<path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-6 1-9.5Z"/>',
    ' fill="currentColor" stroke="none"',
  ),
  reloj: svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>'),
  play: svg('<path d="M8 5v14l11-7z"/>', ' fill="currentColor" stroke="none"'),
  flecha: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  cerrar: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  buscar: svg('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
  camara: svg(
    '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
  ),
}
