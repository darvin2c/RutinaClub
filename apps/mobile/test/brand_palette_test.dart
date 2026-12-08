import 'dart:convert';
import 'dart:io';

import 'package:easygym/core/brand/brand_palette.dart';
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

  test('el relleno con letra blanca se lee (4,5:1)', () {
    final p = brandPalette('#e4572e');
    expect(p.light.fillForeground, '#ffffff');
    expect(contrastRatio(p.light.fill, '#ffffff'), greaterThanOrEqualTo(4.5));
  });
}
