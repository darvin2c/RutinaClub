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

  test('la letra sobre el color es el grafito de la marca', () {
    expect(hexColor(OnColorInk.light), RcColor.grafito);
    expect(hexColor(OnColorInk.dark), RcNeutro.n950);
  });

  test('el naranja de fábrica queda exacto con letra grafito, en claro y en oscuro', () {
    final p = brandPalette(Brand.defaultColor);
    expect((p.light.fill, p.light.fillForeground), ('#ff5a1f', '#1d2026'));
    expect((p.dark.fill, p.dark.fillForeground), ('#ff5a1f', '#15171c'));
  });

  test('en todos los casos la letra se lee sobre el relleno (4,5:1)', () {
    for (final c in cases) {
      final p = brandPalette(c['hex'] as String);
      expect(contrastRatio(p.light.fill, p.light.fillForeground), greaterThanOrEqualTo(4.5), reason: '${c['hex']} claro');
      expect(contrastRatio(p.dark.fill, p.dark.fillForeground), greaterThanOrEqualTo(4.5), reason: '${c['hex']} oscuro');
    }
  });

  test('el relleno con letra blanca se lee (4,5:1)', () {
    final p = brandPalette('#e4572e');
    expect(p.light.fillForeground, '#ffffff');
    expect(contrastRatio(p.light.fill, '#ffffff'), greaterThanOrEqualTo(4.5));
  });
}
