import 'package:easygym/core/brand/brand_palette.dart';
import 'package:easygym/core/brand/rutina_club_marca.dart';
import 'package:easygym/core/theme/app_theme.dart';
import 'package:easygym/models/org.dart';
import 'package:easygym/ui/brand/rc_logo.dart';
import 'package:easygym/ui/fx/brand_fx.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fake_api.dart';
import 'support/harness.dart';

String _hex(Color c) => '#${(c.toARGB32() & 0xffffff).toRadixString(16).padLeft(6, '0')}';

double _contrast(Color a, Color b) => contrastRatio(_hex(a), _hex(b));

void main() {
  group('Marca de Rutina Club (Check)', () {
    test('los pares de docs/MARCA.md llegan a AA, en claro y en oscuro', () {
      for (final b in [BrandColors.rutinaClubLight, BrandColors.rutinaClubDark]) {
        final g = b.grays;
        // Letra blanca en negrita sobre el naranja (3,1:1, decisión del dueño), nunca grafito.
        expect(b.fillForeground, Colors.white);
        expect(_hex(b.fill), '#ff5a1f', reason: 'el mismo naranja en claro y en oscuro');
        expect(_contrast(b.fillForeground, b.fill), greaterThanOrEqualTo(onFillContrast), reason: 'letra sobre el botón');
        expect(_contrast(b.fillForeground, b.fillHover), greaterThanOrEqualTo(onFillContrast), reason: 'al tocar');
        expect(b.onMesh, Colors.white);
        // Ningún tono de la malla es más claro que lo que la letra blanca aguanta; sin brillo blanco encima.
        for (final tone in [b.fill, b.lightTone, b.deepTone, b.accentTone]) {
          expect(_contrast(b.onMesh, tone), greaterThanOrEqualTo(onFillContrast), reason: _hex(tone));
        }
        expect(b.shineUnderInk, isFalse);
        expect(b.meshInk(0.8), Colors.white, reason: 'sin margen, la letra va a pleno');
        // Enlaces y botón suave sobre la hoja.
        expect(_contrast(b.primary, g.card), greaterThanOrEqualTo(4.5), reason: 'enlaces');
        expect(_contrast(b.softForeground, b.soft), greaterThanOrEqualTo(4.5), reason: 'botón suave');
        expect(_contrast(g.foreground, g.card), greaterThanOrEqualTo(4.5));
        expect(_contrast(g.mutedForeground, g.card), greaterThanOrEqualTo(4.5));
        // Bloques planos: sin degradados.
        expect(b.heroGradient.colors.toSet(), {b.fill});
      }
    });

    test('un gym sigue con su color, su degradado y texto blanco sobre la malla', () {
      final gym = BrandColors.of(const Brand(color: '#2563eb', appTheme: 'light'));
      expect(gym.platform, isFalse);
      expect(gym.onMesh, Colors.white);
      // Un degradado sutil de su mismo color (nada de girar hacia mostaza, marrón o frambuesa).
      expect(gym.heroGradient.colors.toSet(), hasLength(2));
      for (final tone in [gym.lightTone, gym.deepTone, gym.accentTone, ...gym.ringColors]) {
        final d = (HSLColor.fromColor(tone).hue - HSLColor.fromColor(gym.fill).hue).abs();
        expect(d > 180 ? 360 - d : d, lessThanOrEqualTo(7), reason: 'mismo tono: ${_hex(tone)}');
      }
      expect(buildTheme(const Brand(color: '#2563eb', appTheme: 'light')).textTheme.bodyMedium!.fontFamily, 'Manrope');
      expect(buildTheme(Brand.rutinaClub).textTheme.bodyMedium!.fontFamily, RcFont.text);
    });

    test('un gym sin color elegido va en el naranja de fábrica con letra blanca, también en la malla', () {
      expect(Brand.defaultColor, _hex(RcColor.naranja));
      for (final dark in [false, true]) {
        final gym = BrandColors.of(Brand(color: Brand.defaultColor, appTheme: dark ? 'dark' : 'light'));
        expect(gym.platform, isFalse);
        expect(_hex(gym.fill), '#ff5a1f', reason: 'el naranja exacto');
        expect(gym.fillForeground, Colors.white);
        expect(gym.darkInk, isFalse);
        expect(gym.onMesh, Colors.white, reason: 'blanco sobre la malla, no grafito');
        // Ningún tono de la malla o del degradado baja del 3:1 bajo la letra blanca.
        for (final tone in [gym.fill, gym.lightTone, gym.deepTone, gym.accentTone, ...gym.heroGradient.colors]) {
          expect(_contrast(gym.onMesh, tone), greaterThanOrEqualTo(onFillContrast), reason: _hex(tone));
        }
        expect(gym.shineUnderInk, isFalse);
        expect(_contrast(gym.onMesh, Color.alphaBlend(gym.meshChip(0.2), gym.fill)), greaterThanOrEqualTo(onFillContrast));
      }
    });

    test('un color claro lleva grafito sobre la malla; uno fuerte, blanco', () {
      for (final hex in ['#fde047', '#38bdf8', '#6ee7b7', '#a78bfa', '#ffc233', '#14b8a6']) {
        final gym = BrandColors.of(Brand(color: hex, appTheme: 'light'));
        expect(gym.onMesh, RcColor.grafito, reason: hex);
        for (final tone in [gym.fill, gym.lightTone, gym.deepTone, gym.accentTone]) {
          expect(_contrast(gym.onMesh, tone), greaterThanOrEqualTo(4.5), reason: '$hex ${_hex(tone)}');
        }
      }
      for (final hex in ['#ff5a1f', '#ea580c', '#2563eb', '#7c3aed', '#1e3a8a', '#15803d', '#db2777']) {
        final gym = BrandColors.of(Brand(color: hex, appTheme: 'light'));
        expect(gym.onMesh, Colors.white, reason: hex);
        for (final tone in [gym.fill, gym.lightTone, gym.deepTone, gym.accentTone]) {
          expect(_contrast(gym.onMesh, tone), greaterThanOrEqualTo(onFillContrast), reason: '$hex ${_hex(tone)}');
        }
      }
    });

    testWidgets('sin sesión la app es Rutina Club y sigue el modo del teléfono', (tester) async {
      tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      await pumpApp(tester, demoApi(), signedIn: false);
      final b = BrandColors.read(tester.element(find.byKey(const Key('go-login'))));
      expect(b.platform, isTrue);
      expect(b.dark, isTrue);
      expect(b.fill, BrandColors.rutinaClubDark.fill);
      // El logo de la bienvenida (símbolo y nombre a trazos) con su nombre para TalkBack.
      expect(find.byType(RcSymbol), findsWidgets);
      expect(find.byType(RcWordmark), findsOneWidget);
      final semantics = tester.ensureSemantics();
      expect(find.bySemanticsLabel('Rutina Club'), findsWidgets);
      semantics.dispose();
    });

    testWidgets('con un gym activo la app toma su marca, no la de Rutina Club', (tester) async {
      await pumpApp(tester, demoApi());
      final b = BrandColors.read(tester.element(find.byType(Scaffold).first));
      expect(b.platform, isFalse);
    });

    testWidgets('el logo se dibuja a cualquier tamaño (chico, horizontal y vertical)', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Column(
            children: [
              RcSymbol(width: 16),
              RcSymbol(width: 120, ink: RcInk.onOrange),
              RcLogo(capHeight: 12),
              RcLogo(capHeight: 20, vertical: true, ink: RcInk.dark),
            ],
          ),
        ),
      );
      expect(tester.takeException(), isNull);
      // Horizontal: el símbolo mide 1,3 mayúsculas y va separado 0,36.
      final row = tester.getSize(find.byType(RcLogo).first);
      expect(row.height, closeTo(12 * 1.3, 0.01));
      expect(row.width, closeTo(12 * 1.3 / RcSymbol.aspect + 12 * 0.36 + RcWordmark.sizeFor(12).width, 0.01));
    });
  });
}
