import 'dart:convert';
import 'dart:io';

import 'package:easygym/core/brand/brand_palette.dart';
import 'package:easygym/core/brand/rutina_club_marca.dart';
import 'package:easygym/core/theme/app_theme.dart';
import 'package:easygym/models/org.dart';
import 'package:flutter_test/flutter_test.dart';

/// Compara el puerto a Dart con la versión TS (`packages/shared/src/brand-color.ts`).
/// Los casos se generan con `node tool/gen_palette_fixture.mjs`.
void main() {
  final cases = (jsonDecode(File('test/fixtures/brand_palette_cases.json').readAsStringSync()) as List)
      .cast<Map<String, dynamic>>();

  test('hay casos de la versión TS', () => expect(cases.length, greaterThan(200)));

  for (final c in cases) {
    final hex = c['hex'] as String;
    test('brandPalette($hex) igual que en TS', () {
      final want = c['palette'] as Map<String, dynamic>;
      final got = brandPalette(hex);
      expect(got.light.toJson(), want['light'], reason: 'claro');
      expect(got.dark.toJson(), want['dark'], reason: 'oscuro');
      expect(got.paper, want['paper']);
      expect(got.lightened, want['lightened']);
      expect(got.nearWhite, want['nearWhite']);
      expect(got.reddish, want['reddish']);
    });
  }

  test('normalizeBrandColor', () {
    expect(normalizeBrandColor(' 2563EB '), '#2563eb');
    expect(normalizeBrandColor('#abc'), isNull);
    expect(normalizeBrandColor('azul'), isNull);
  });

  test('la letra oscura (para los colores claros) es el grafito de la marca', () {
    expect(hexColor(OnColorInk.light), RcColor.grafito);
    expect(hexColor(OnColorInk.dark), RcNeutro.n950);
  });

  test('el naranja de fábrica queda exacto con letra blanca, en claro y en oscuro (decisión del dueño)', () {
    final p = brandPalette(Brand.defaultColor);
    expect((p.light.fill, p.light.fillForeground), ('#ff5a1f', '#ffffff'));
    expect((p.dark.fill, p.dark.fillForeground), ('#ff5a1f', '#ffffff'));
  });

  test('blanco sobre todo color fuerte; grafito solo en los claros, donde el blanco no llega a 3:1', () {
    for (final hex in ['#ff5a1f', '#ea580c', '#db2777', '#15803d']) {
      expect(brandPalette(hex).light.fillForeground, '#ffffff', reason: hex);
    }
    for (final hex in ['#ffc233', '#38bdf8', '#6ee7b7', '#ff6a33']) {
      expect(brandPalette(hex).light.fillForeground, '#1d2026', reason: hex);
    }
  });

  test('en todos los casos la letra (en seminegrita) llega a 3:1 sobre el relleno', () {
    for (final c in cases) {
      final p = brandPalette(c['hex'] as String);
      expect(contrastRatio(p.light.fill, p.light.fillForeground), greaterThanOrEqualTo(onFillContrast), reason: '${c['hex']} claro');
      expect(contrastRatio(p.dark.fill, p.dark.fillForeground), greaterThanOrEqualTo(onFillContrast), reason: '${c['hex']} oscuro');
    }
  });

  test('el relleno con letra blanca llega a 3:1', () {
    final p = brandPalette('#e4572e');
    expect(p.light.fillForeground, '#ffffff');
    expect(contrastRatio(p.light.fill, '#ffffff'), greaterThanOrEqualTo(onFillContrast));
  });
}
