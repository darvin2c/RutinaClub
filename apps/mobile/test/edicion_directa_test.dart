// Editar el borrador a mano, sin escribirle a la IA (dirección B, «Mesa de trabajo»): cada acción con el repositorio
// de demostración. La cadena contra la API real está en edicion_directa_api_test.dart.

import 'package:clock/clock.dart';
import 'package:easygym/app.dart';
import 'package:easygym/pro/fake.dart';
import 'package:easygym/pro/models.dart';
import 'package:easygym/state/services.dart';
import 'package:easygym/ui/fx/kit.dart';
import 'package:easygym/ui/hilo/hilo.dart';
import 'package:easygym/ui/pro/thread_screen.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/harness.dart';
import 'support/phase4.dart';

void main() {
  setUpAll(initFormats);
  final today = DateTime(2026, 12, 12, 10, 24);

  ProviderContainer box(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byType(EasyGymApp)));
  GoRouter router(WidgetTester tester) => box(tester).read(routerProvider);
  FakeAiRepository fakeAi(WidgetTester tester) => box(tester).read(servicesProvider).ai as FakeAiRepository;

  Future<void> open(WidgetTester tester, Finder f) async {
    await tapIn(tester, f);
    await settle(tester, 20);
  }

  /// El ajuste de la rutina (o la dieta) que el cliente ya tiene, abierto en la mesa de trabajo.
  Future<String> editing(WidgetTester tester, {String client = 'sofia', DraftKind kind = DraftKind.routine, bool edit = true}) async {
    await pumpApp(tester, proApi());
    final id = await fakeAi(tester).editPlan(client, kind);
    router(tester).push(edit ? editPlanPath(id) : '/pro/hilo?id=$id');
    await settle(tester, 30);
    return id;
  }

  Future<void> done(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 7));
  }

  String rowsOf(WidgetTester tester, String section) {
    final v = tester.widget<DraftCard>(find.byType(DraftCard).last).draft.current;
    return v.section(section)!.rows.map((r) => r.id).join(',');
  }

  group('Mesa de trabajo', () {
    testWidgets('«Editar» se ve en el borrador; en edición el plan entero, asas y «Agregar»; «Listo» vuelve', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester, edit: false);
        expect(find.byKey(const Key('draft-edit')), findsOneWidget);
        expect(find.text('Editar'), findsOneWidget);
        // Cada fila dice que se toca para cambiarla.
        await reveal(tester, find.byKey(const Key('editable-a1')));
        expect(find.byKey(const Key('editable-a1')), findsOneWidget);
        expect(find.byType(DragHandle), findsNothing);
        expect(find.byKey(const Key('add-section')), findsNothing);
        // Un ajuste igual al plan de hoy: nada que aprobar.
        expect(find.byKey(const Key('to-assign')), findsNothing);
        expect(find.byKey(const Key('adjust-hint')), findsOneWidget);
        expect(find.text('Su rutina de hoy · cámbiala aquí'), findsOneWidget);
        expect(find.text('Sofía no ve los cambios hasta que apruebes'), findsOneWidget);

        await open(tester, find.byKey(const Key('draft-edit')));
        expect(find.text('Listo'), findsOneWidget);
        expect(find.byKey(const Key('edit-hint')), findsOneWidget);
        expect(find.byType(DragHandle), findsWidgets);
        expect(find.byKey(const Key('add-row-A')), findsOneWidget);
        await reveal(tester, find.byKey(const Key('add-section')));
        expect(find.text('Agregar un día'), findsOneWidget);
        expect(find.byKey(const Key('section-edit-C')), findsOneWidget);

        await open(tester, find.byKey(const Key('draft-edit')));
        expect(find.byKey(const Key('edit-hint')), findsNothing);
        expect(find.byType(DragHandle), findsNothing);
        await done(tester);
      });
    });

    testWidgets('deslizar quita la fila al instante; «Deshacer» la devuelve; el aviso se va solo', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await reveal(tester, find.byKey(const Key('row-a2')));
        await tester.drag(find.byKey(const Key('row-a2')), const Offset(-500, 0));
        await settle(tester, 20);
        expect(find.byKey(const Key('row-a2')), findsNothing);
        expect(find.text('Quitaste «Press de pecho en máquina»'), findsOneWidget);
        expect(find.byKey(const Key('change-bar')), findsNothing, reason: 'el aviso va en su lugar');
        expect(find.byKey(const Key('to-assign')), findsOneWidget, reason: 'ya hay algo que aprobar');

        await open(tester, find.byKey(const Key('undo-snack-action')));
        expect(find.byKey(const Key('undo-snack')), findsNothing);
        await reveal(tester, find.byKey(const Key('row-a2')));
        expect(find.byKey(const Key('row-a2')), findsOneWidget);

        // Otra vez, y se deja pasar: a los 6 s el aviso se va y queda la barra de cambios.
        await tester.drag(find.byKey(const Key('row-a2')), const Offset(-500, 0));
        await settle(tester, 20);
        expect(find.byKey(const Key('undo-snack')), findsOneWidget);
        await tester.pump(const Duration(seconds: 7));
        await settle(tester);
        expect(find.byKey(const Key('undo-snack')), findsNothing);
        expect(find.byKey(const Key('change-bar')), findsOneWidget);
        expect(find.text('1 fila cambiada'), findsOneWidget);
        await done(tester);
      });
    });

    testWidgets('dos filas deslizadas seguidas: se van las dos y queda la última para deshacer', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await reveal(tester, find.byKey(const Key('row-a3')));
        await tester.drag(find.byKey(const Key('row-a2')), const Offset(-500, 0));
        await tester.pump(const Duration(milliseconds: 400));
        await tester.drag(find.byKey(const Key('row-a3')), const Offset(-500, 0));
        await settle(tester, 30);
        expect(tester.takeException(), isNull);
        expect(rowsOf(tester, 'A'), 'a1,a4,a5');
        expect(find.text('Quitaste «Remo sentado en polea baja»'), findsOneWidget);
        await open(tester, find.byKey(const Key('undo-snack-action')));
        expect(rowsOf(tester, 'A'), 'a1,a3,a4,a5', reason: 'deshace solo la última');
        await done(tester);
      });
    });

    testWidgets('quitar y deshacer deja el ajuste igual al plan: otra vez nada que aprobar', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await reveal(tester, find.byKey(const Key('row-a2')));
        await tester.drag(find.byKey(const Key('row-a2')), const Offset(-500, 0));
        await settle(tester, 20);
        expect(find.byKey(const Key('to-assign')), findsOneWidget);
        await open(tester, find.byKey(const Key('undo-snack-action')));
        expect(find.byKey(const Key('to-assign')), findsNothing);
        expect(find.byKey(const Key('adjust-hint')), findsOneWidget);
        await done(tester);
      });
    });

    testWidgets('fila abierta: peso con que empieza, nota, «Quitar»', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await open(tester, find.byKey(const Key('row-a1')));
        expect(find.byKey(const Key('editor-a1')), findsOneWidget);
        expect(find.text('Sin peso'), findsOneWidget);
        await tapIn(tester, find.bySemanticsLabel('Más Peso'));
        await tapIn(tester, find.bySemanticsLabel('Más Peso'));
        await tester.pump();
        expect(find.text('5 kg'), findsOneWidget);
        await tapIn(tester, find.bySemanticsLabel('Más Peso'));
        await tester.pump();
        expect(find.text('7,5 kg'), findsOneWidget);
        await tapIn(tester, find.byKey(const Key('editor-note')));
        await tester.enterText(find.byKey(const Key('editor-note')), 'Baja lento, 3 segundos');
        // «Listo» al pie, junto a la nota (la ✕ de arriba puede haber quedado fuera de la pantalla).
        await settle(tester); // el campo con foco desplaza la lista para quedar a la vista
        await open(tester, find.byKey(const Key('editor-done')));
        expect(find.byKey(const Key('editor-a1')), findsNothing);
        await reveal(tester, find.byKey(const Key('row-a1')));
        expect(find.descendant(of: find.byKey(const Key('row-a1')), matching: find.text('7,5 kg · Baja lento, 3 segundos')), findsOneWidget);
        expect(find.byKey(const Key('changed-a1')), findsOneWidget);

        // Volver a abrirla y quitarla desde el editor.
        await open(tester, find.byKey(const Key('row-a1')));
        expect(find.text('7,5 kg'), findsOneWidget, reason: 'abre con lo guardado');
        await open(tester, find.byKey(const Key('editor-remove')));
        expect(find.byKey(const Key('row-a1')), findsNothing);
        expect(find.byKey(const Key('editor-a1')), findsNothing);
        expect(find.textContaining('Quitaste «Sentadilla goblet'), findsOneWidget);
        await done(tester);
      });
    });

    testWidgets('el peso baja a «Sin peso» y la nota se borra', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await open(tester, find.byKey(const Key('row-a1')));
        await tapIn(tester, find.bySemanticsLabel('Más Peso'));
        await tester.pump();
        await tapIn(tester, find.byKey(const Key('editor-note')));
        await tester.enterText(find.byKey(const Key('editor-note')), 'Nota');
        await settle(tester);
        await open(tester, find.byKey(const Key('editor-done')));
        await open(tester, find.byKey(const Key('row-a1')));
        await tapIn(tester, find.bySemanticsLabel('Menos Peso'));
        await tester.pump();
        expect(find.text('Sin peso'), findsOneWidget);
        await tapIn(tester, find.byKey(const Key('editor-note')));
        await tester.enterText(find.byKey(const Key('editor-note')), '');
        await settle(tester);
        await open(tester, find.byKey(const Key('editor-done')));
        final row = tester.widget<DraftRowTile>(find.ancestor(of: find.byKey(const Key('row-a1')), matching: find.byType(DraftRowTile))).row;
        expect(row.targetWeightKg, isNull);
        expect(row.notes, isNull);
        await done(tester);
      });
    });

    testWidgets('cambiar por cualquiera del catálogo (no solo los parecidos), con el motivo si no le conviene', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await open(tester, find.byKey(const Key('row-a1')));
        await open(tester, find.byKey(const Key('editor-search')));
        expect(find.byKey(const Key('catalog-picker')), findsOneWidget);
        expect(find.text('Cambiar «Sentadilla goblet con kettlebell» por'), findsOneWidget);
        await tester.enterText(find.byKey(const Key('catalog-search')), 'sentadilla');
        await settle(tester, 20);
        expect(find.byKey(const Key('pick-Sentadilla con barra')), findsOneWidget);
        expect(find.text('Carga la rodilla'), findsOneWidget, reason: 'el motivo, antes de elegir');
        expect(find.byKey(const Key('pick-Sentadilla goblet con kettlebell')), findsNothing, reason: 'la que ya está no se ofrece');
        await tester.enterText(find.byKey(const Key('catalog-search')), 'zzz');
        await settle(tester, 20);
        expect(find.textContaining('No encontramos «zzz»'), findsOneWidget);
        await tester.enterText(find.byKey(const Key('catalog-search')), 'prensa');
        await settle(tester, 20);
        final pick = find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('pick-Prensa'));
        expect(pick, findsWidgets);
        final name = (tester.widget(pick.first).key! as ValueKey<String>).value.substring(5);
        await open(tester, pick.first);
        expect(find.byKey(const Key('catalog-picker')), findsNothing);
        // Elegido como un chip, y se aplica al cerrar.
        expect(find.byKey(Key('swap-$name')), findsOneWidget);
        await open(tester, find.byKey(const Key('editor-done')));
        await reveal(tester, find.byKey(const Key('row-a1')));
        expect(find.descendant(of: find.byKey(const Key('row-a1')), matching: find.text(name)), findsOneWidget);
        expect(find.descendant(of: find.byKey(const Key('row-a1')), matching: find.text('Sentadilla goblet con kettlebell')), findsOneWidget, reason: 'lo de antes, tachado');
        await done(tester);
      });
    });

    testWidgets('agregar del catálogo al final del día; si no le conviene, la advertencia sale como con la IA', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await open(tester, find.byKey(const Key('add-row-B')));
        expect(find.text('Agregar al Día B'), findsOneWidget);
        await tester.enterText(find.byKey(const Key('catalog-search')), 'barra');
        await settle(tester, 20);
        await open(tester, find.byKey(const Key('pick-Sentadilla con barra')));
        expect(find.text('Agregaste «Sentadilla con barra» al Día B · revisa la advertencia'), findsOneWidget);
        await reveal(tester, find.byKey(const Key('draft-safety')));
        expect(find.byKey(const Key('draft-safety')), findsOneWidget);
        expect(find.textContaining('Sentadilla con barra: carga la rodilla'), findsOneWidget);
        final added = find.byWidgetPredicate((w) => w is DraftRowTile && w.row.name == 'Sentadilla con barra');
        expect(tester.widget<DraftRowTile>(added).warned, isTrue);
        expect(tester.widget<DraftRowTile>(added).op, 'add');
        expect(find.descendant(of: added, matching: find.text('NUEVO')), findsOneWidget);
        expect(rowsOf(tester, 'B').split(',').last, tester.widget<DraftRowTile>(added).row.id, reason: 'al final del día');
        await done(tester);
      });
    });

    testWidgets('sin arrastrar: «Bajar» y «Subir» (TalkBack) mueven la fila', (tester) async {
      await withClock(Clock.fixed(today), () async {
        final h = tester.ensureSemantics();
        await editing(tester);
        expect(rowsOf(tester, 'A'), 'a1,a2,a3,a4,a5');
        await reveal(tester, find.byKey(const Key('row-a1')));
        final node = tester.getSemantics(find.byKey(const Key('row-a1')));
        final down = node.getSemanticsData().customSemanticsActionIds!.map(CustomSemanticsAction.getAction).firstWhere((a) => a!.label == 'Bajar')!;
        node.owner!.performAction(node.id, SemanticsAction.customAction, CustomSemanticsAction.getIdentifier(down));
        await settle(tester, 20);
        expect(rowsOf(tester, 'A'), 'a2,a1,a3,a4,a5');
        expect(find.text('Moviste «Sentadilla goblet con kettlebell»'), findsOneWidget);
        expect(find.descendant(of: find.byKey(const Key('row-a1')), matching: find.text('MOVIDO')), findsOneWidget);
        h.dispose();
        await done(tester);
      });
    });

    testWidgets('en la fila abierta, «Subir» y «Bajar» (en un día largo arrastrar hasta el borde no alcanza)', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await open(tester, find.byKey(const Key('row-a1')));
        expect(tester.widget<IconButton>(find.byKey(const Key('editor-up'))).onPressed, isNull, reason: 'ya es la primera');
        await open(tester, find.byKey(const Key('editor-down')));
        await open(tester, find.byKey(const Key('editor-down')));
        expect(rowsOf(tester, 'A'), 'a2,a3,a1,a4,a5');
        expect(find.byKey(const Key('editor-a1')), findsOneWidget, reason: 'sigue abierta para seguir moviéndola');
        await open(tester, find.byKey(const Key('editor-up')));
        expect(rowsOf(tester, 'A'), 'a2,a1,a3,a4,a5');
        await done(tester);
      });
    });

    testWidgets('arrastrar por el asa reordena dentro del día', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await reveal(tester, find.byKey(const Key('row-a1')));
        await tester.ensureVisible(find.byKey(const Key('row-a1')));
        await settle(tester, 4);
        final handle = find.descendant(of: find.byKey(const Key('row-a1')), matching: find.byType(DragHandle));
        final from = tester.getCenter(handle);
        // Hasta el centro de la tercera (y un poco más): queda tercera. La distancia es la del orden, se vea o no.
        final to = from + Offset(0, tester.getCenter(find.byKey(const Key('row-a3'))).dy - tester.getCenter(find.byKey(const Key('row-a1'))).dy + 6);
        final g = await tester.startGesture(from);
        await tester.pump(const Duration(milliseconds: 100));
        for (var i = 1; i <= 10; i++) {
          await g.moveTo(Offset(from.dx, from.dy + (to.dy - from.dy) * i / 10));
          await tester.pump(const Duration(milliseconds: 30));
        }
        await g.up();
        await settle(tester, 20);
        expect(rowsOf(tester, 'A'), 'a2,a3,a1,a4,a5');
        await done(tester);
      });
    });
  });

  group('Un borrador nuevo (no un ajuste)', () {
    testWidgets('recién armado por la IA: «Editar», quitar, agregar y mover a mano, y sigue «Listo para asignar»', (tester) async {
      await withClock(Clock.fixed(DateTime(2026, 12, 10, 10, 24)), () async {
        await pumpApp(tester, proApi());
        await tapIn(tester, find.byKey(const Key('idea-sofia')));
        await settle(tester);
        await tapIn(tester, find.byKey(const Key('answer-Ninguna')));
        await settle(tester);
        expect(find.text('Sofía aún no lo ve'), findsOneWidget);
        await open(tester, find.byKey(const Key('draft-edit')));
        expect(find.byKey(const Key('edit-hint')), findsOneWidget);
        final card = tester.widget<DraftCard>(find.byType(DraftCard).last).draft.current;
        final day = card.sections.first;
        final victim = day.rows[1];
        await reveal(tester, find.byKey(Key('row-${victim.id}')));
        await tester.drag(find.byKey(Key('row-${victim.id}')), const Offset(-500, 0));
        await settle(tester, 20);
        expect(find.text('Quitaste «${victim.name}»'), findsOneWidget);
        await open(tester, find.byKey(Key('add-row-${day.key}')));
        await tester.enterText(find.byKey(const Key('catalog-search')), 'prensa');
        await settle(tester, 20);
        final pick = find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('pick-'));
        await open(tester, pick.first);
        expect(find.textContaining('Agregaste «'), findsOneWidget);
        expect(rowsOf(tester, day.key).split(',').contains(victim.id), isFalse);
        await reveal(tester, find.byKey(const Key('to-assign')));
        expect(find.text('Listo para asignar'), findsOneWidget);
        await done(tester);
      });
    });
  });

  group('Días y comidas', () {
    testWidgets('agregar un día, renombrar otro y pasarlo a un día ocupado (se intercambian), quitar uno', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await open(tester, find.byKey(const Key('add-section')));
        expect(find.text('Agregaste el Día D'), findsOneWidget);
        await reveal(tester, find.text('Sin ejercicios todavía.'));
        expect(find.text('Sin ejercicios todavía.'), findsOneWidget);

        await open(tester, find.byKey(const Key('section-edit-B')));
        expect(find.byKey(const Key('section-sheet')), findsOneWidget);
        await tester.enterText(find.byKey(const Key('section-name')), 'Piernas');
        await tester.tap(find.byKey(const Key('weekday-1')));
        await tester.pump();
        expect(find.text('El lunes ya es del Día A: pasa al miércoles.'), findsOneWidget);
        await open(tester, find.byKey(const Key('section-save')));
        expect(find.text('Cambiaste el Día B'), findsOneWidget);
        await reveal(tester, find.text('PIERNAS · LUNES'));
        expect(find.text('PIERNAS · LUNES'), findsOneWidget);
        expect(find.text('DÍA A · MIÉRCOLES'), findsOneWidget);

        await open(tester, find.byKey(const Key('section-edit-C')));
        expect(find.text('Quitar este día y lo que tiene'), findsOneWidget);
        await open(tester, find.byKey(const Key('section-remove')));
        expect(find.byKey(const Key('row-c1')), findsNothing);
        expect(find.text('Quitaste el Día C'), findsOneWidget);
        expect(find.text('3 cambios'), findsNothing, reason: 'mientras está el aviso no va la barra');
        await open(tester, find.byKey(const Key('undo-snack-action')));
        await reveal(tester, find.byKey(const Key('row-c1')));
        expect(find.byKey(const Key('row-c1')), findsOneWidget);
        await done(tester);
      });
    });

    testWidgets('guardar sin cambiar nada no se puede; el único día no se quita', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester);
        await open(tester, find.byKey(const Key('section-edit-A')));
        expect(tester.widget<BrandButton>(find.byKey(const Key('section-save'))).onTap, isNull);
        Navigator.of(tester.element(find.byKey(const Key('section-sheet')))).pop();
        await settle(tester);
        for (final k in ['B', 'C']) {
          await open(tester, find.byKey(Key('section-edit-$k')));
          await open(tester, find.byKey(const Key('section-remove')));
          await tester.pump(const Duration(seconds: 7));
        }
        await open(tester, find.byKey(const Key('section-edit-A')));
        expect(find.text('Es el único día: no se puede quitar'), findsOneWidget);
        expect(tester.widget<TextButton>(find.byKey(const Key('section-remove'))).onPressed, isNull);
        await done(tester);
      });
    });

    testWidgets('dieta: agregar una comida, cambiarle la hora y agregarle un alimento', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await editing(tester, client: 'milagros', kind: DraftKind.diet);
        expect(find.text('Agregar alimento'), findsWidgets);
        await reveal(tester, find.byKey(const Key('add-section')));
        expect(find.text('Agregar una comida'), findsOneWidget);
        await open(tester, find.byKey(const Key('section-edit-cena')));
        expect(find.text('20:00'), findsOneWidget);
        await tapIn(tester, find.bySemanticsLabel('Más Hora'));
        await tester.pump();
        expect(find.text('20:15'), findsOneWidget);
        await open(tester, find.byKey(const Key('section-save')));
        expect(find.text('Cambiaste la cena'), findsOneWidget);
        await reveal(tester, find.text('CENA · 20:15'));
        expect(find.text('CENA · 20:15'), findsOneWidget);

        // Una comida nueva pide nombre y hora antes de crearse.
        await open(tester, find.byKey(const Key('add-section')));
        expect(find.text('Comida nueva'), findsOneWidget);
        expect(tester.widget<BrandButton>(find.byKey(const Key('section-save'))).onTap, isNull, reason: 'sin nombre no se agrega');
        expect(find.byKey(const Key('section-remove')), findsNothing);
        await tester.enterText(find.byKey(const Key('section-name')), 'Merienda');
        await tester.pump();
        expect(find.text('15:00'), findsOneWidget, reason: 'el medio del hueco más largo (almuerzo 13:30 → media tarde 17:00)');
        await tapIn(tester, find.bySemanticsLabel('Menos Hora'));
        await tester.pump();
        await open(tester, find.byKey(const Key('section-save')));
        expect(find.text('Agregaste la merienda'), findsOneWidget);
        await reveal(tester, find.text('MERIENDA · 14:45'));
        expect(find.text('MERIENDA · 14:45'), findsOneWidget);
        await tester.pump(const Duration(seconds: 7));

        await open(tester, find.byKey(const Key('add-row-cena')));
        expect(find.text('Agregar a Cena'), findsOneWidget);
        await tester.enterText(find.byKey(const Key('catalog-search')), 'hígado');
        await settle(tester, 20);
        expect(find.text('No le gusta'), findsOneWidget);
        await open(tester, find.byKey(const Key('pick-Hígado de res')));
        expect(find.textContaining('revisa la advertencia'), findsOneWidget);
        await done(tester);
      });
    });
  });

  group('El plan que ya tiene', () {
    testWidgets('en la ficha, «Editar» la rutina abre el ajuste en la mesa de trabajo; dos veces, el mismo', (tester) async {
      await withClock(Clock.fixed(today), () async {
        await pumpApp(tester, proApi(), withServices: demo4);
        router(tester).push('/pro/cliente/lucia?nombre=Lucía Fernández');
        await settle(tester);
        expect(find.byKey(const Key('client-edit-routine')), findsOneWidget);
        expect(find.byKey(const Key('client-edit-diet')), findsNothing, reason: 'no tiene dieta: se arma, no se edita');
        await open(tester, find.byKey(const Key('client-edit-routine')));
        final screen = tester.widget<ThreadScreen>(find.byType(ThreadScreen));
        expect(screen.startEditing, isTrue);
        expect(find.byKey(const Key('edit-hint')), findsOneWidget);
        expect(find.text('Ajuste para Lucía'), findsWidgets);
        router(tester).pop();
        await settle(tester);
        await open(tester, find.byKey(const Key('client-edit-routine')));
        expect(tester.widget<ThreadScreen>(find.byType(ThreadScreen)).threadId, screen.threadId, reason: 'retoma el ajuste abierto');
        await done(tester);
      });
    });

    testWidgets('aprobado: «Editar la rutina» abre otro ajuste, sin escribirle a la IA', (tester) async {
      await withClock(Clock.fixed(today), () async {
        final id = await editing(tester);
        await reveal(tester, find.byKey(const Key('row-a2')));
        await tester.drag(find.byKey(const Key('row-a2')), const Offset(-500, 0));
        await settle(tester, 20);
        await tester.pump(const Duration(seconds: 7));
        await open(tester, find.byKey(const Key('to-assign')));
        expect(find.text('Aprobar ajuste para Sofía'), findsOneWidget);
        await settle(tester, 30);
        await tester.drag(find.byKey(const Key('swipe-knob')), const Offset(500, 0));
        await settle(tester, 40);
        expect(find.text('Ajuste para Sofía'), findsWidgets, reason: 'volvió al hilo');
        await reveal(tester, find.byKey(const Key('assigned')));
        expect(find.byKey(const Key('assigned')), findsOneWidget);
        await reveal(tester, find.byKey(const Key('edit-plan')));
        expect(find.text('Editar la rutina'), findsOneWidget);
        await open(tester, find.byKey(const Key('edit-plan')));
        final next = tester.widget<ThreadScreen>(find.byType(ThreadScreen));
        expect(next.threadId, isNot(id));
        expect(next.startEditing, isTrue);
        expect(find.byKey(const Key('edit-hint')), findsOneWidget);
        await done(tester);
      });
    });
  });
}
