// Rutina Club: tokens de marca para Flutter.
// Copia de packages/brand/dart/rutina_club_marca.dart (generado por packages/brand/scripts/generar.mjs).
// Si la marca cambia, vuelve a copiarlo; no editar a mano.
// Es la marca de la plataforma (Entrar, avisos, ícono). Cada gym sigue con su propio color dentro de la app.

import 'package:flutter/painting.dart';

/// Colores base de la marca.
abstract final class RcColor {
  static const naranja = Color(0xFFFF5A1F);
  static const naranjaClaro = Color(0xFFFF6A33);
  static const naranjaTexto = Color(0xFFC2410C);
  static const naranjaTextoOscuro = Color(0xFFFF8A5C);
  static const grafito = Color(0xFF1D2026);
  static const amarillo = Color(0xFFFFC233);
  static const blanco = Color(0xFFFFFFFF);
  static const negro = Color(0xFF000000);
}

/// Escala de neutros, de 950 (más oscuro) a 0 (blanco).
abstract final class RcNeutro {
  static const n0 = Color(0xFFFFFFFF);
  static const n50 = Color(0xFFF3F4F6);
  static const n100 = Color(0xFFECEEF1);
  static const n200 = Color(0xFFDADDE3);
  static const n300 = Color(0xFFC3C7CE);
  static const n400 = Color(0xFFA3A9B5);
  static const n500 = Color(0xFF7C828E);
  static const n600 = Color(0xFF5B616E);
  static const n700 = Color(0xFF3A3F4A);
  static const n800 = Color(0xFF2B2F37);
  static const n900 = Color(0xFF1D2026);
  static const n950 = Color(0xFF15171C);
}

/// Colores con función en modo claro.
abstract final class RcClaro {
  static const fondo = Color(0xFFF3F4F6);
  static const superficie = Color(0xFFFFFFFF);
  static const superficie2 = Color(0xFFECEEF1);
  static const borde = Color(0xFFDADDE3);
  static const texto = Color(0xFF1D2026);
  static const textoSuave = Color(0xFF5B616E);
  static const primario = Color(0xFFFF5A1F);
  static const primarioTexto = Color(0xFFC2410C);
  static const sobrePrimario = Color(0xFFFFFFFF);
  static const acento = Color(0xFFFFC233);
  static const sobreAcento = Color(0xFF1D2026);
  static const foco = Color(0xFF1D2026);
  static const ok = Color(0xFF1F9D55);
  static const okTexto = Color(0xFF157A41);
  static const aviso = Color(0xFFE8A10C);
  static const avisoTexto = Color(0xFF8A5A00);
  static const error = Color(0xFFD92D20);
  static const errorTexto = Color(0xFFB42318);
  static const info = Color(0xFF2F6FDE);
  static const infoTexto = Color(0xFF1F5BC4);
}

/// Colores con función en modo oscuro.
abstract final class RcOscuro {
  static const fondo = Color(0xFF15171C);
  static const superficie = Color(0xFF1F232A);
  static const superficie2 = Color(0xFF2B2F37);
  static const borde = Color(0xFF3A3F4A);
  static const texto = Color(0xFFF2F3F5);
  static const textoSuave = Color(0xFFA3A9B5);
  static const primario = Color(0xFFFF5A1F);
  static const primarioTexto = Color(0xFFFF8A5C);
  static const sobrePrimario = Color(0xFFFFFFFF);
  static const acento = Color(0xFFFFC233);
  static const sobreAcento = Color(0xFF15171C);
  static const foco = Color(0xFFFFC233);
  static const ok = Color(0xFF3DD68C);
  static const okTexto = Color(0xFF3DD68C);
  static const aviso = Color(0xFFF5B83D);
  static const avisoTexto = Color(0xFFF5B83D);
  static const error = Color(0xFFFF6B5E);
  static const errorTexto = Color(0xFFFF8A80);
  static const info = Color(0xFF6EA2FF);
  static const infoTexto = Color(0xFF8DB6FF);
}

/// Tipografía: Bricolage Grotesque para títulos y Figtree para texto (ambas OFL).
abstract final class RcTipo {
  static const familiaTitulos = 'Bricolage Grotesque';
  static const familiaTexto = 'Figtree';
  static const double xs = 12;
  static const double sm = 14;
  static const double base = 16;
  static const double md = 18;
  static const double lg = 20;
  static const double xl = 25;
  static const double t2xl = 31;
  static const double t3xl = 39;
  static const double t4xl = 49;
  static const double t5xl = 61;
  static const double t6xl = 76;
  static const double interlineadoTitulo = 1.05;
  static const double interlineadoTexto = 1.5;
  /// Interletrado de títulos grandes, en em (multiplicar por el tamaño).
  static const double interletradoDisplay = -0.035;
}

/// Radios de esquina.
abstract final class RcRadio {
  static const double sm = 4;
  static const double md = 6;
  static const double lg = 10;
  static const double xl = 16;
  static const double pildora = 999;
}
