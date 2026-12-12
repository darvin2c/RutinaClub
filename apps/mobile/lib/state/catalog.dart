import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/api/api_client.dart';
import '../catalog/models.dart';
import 'services.dart';

/// Lo que encontró la búsqueda del catálogo con esos filtros.
final catalogSearchProvider = FutureProvider.autoDispose.family<CatalogPage<ProCard>, CatalogQuery>(
  (ref, q) => ref.watch(servicesProvider).catalog.search(q),
);

final proProfileProvider = FutureProvider.autoDispose.family<ProProfile, String>(
  (ref, userId) => ref.watch(servicesProvider).catalog.professional(userId),
);

final proReviewsProvider = FutureProvider.autoDispose.family<CatalogPage<Review>, String>(
  (ref, userId) => ref.watch(servicesProvider).catalog.reviews(userId),
);

/// Las solicitudes que mandó quien usa la app (la pendiente va primero).
final myHireRequestsProvider = FutureProvider.autoDispose<List<HireRequest>>((ref) async {
  final list = await ref.watch(servicesProvider).catalog.myRequests();
  return [...list.where((r) => r.pending), ...list.where((r) => !r.pending)];
});

/// A quién puede puntuar; la tarjeta «¿Cómo te va con…?» sale cuando la API dice [Reviewable.prompt].
final reviewableProvider = FutureProvider.autoDispose<List<Reviewable>>(
  (ref) => ref.watch(servicesProvider).catalog.reviewable(),
);

/// El hilo corto de una solicitud. [asPro]: lo ve el profesional.
final hireMessagesProvider = FutureProvider.autoDispose.family<List<HireMessage>, ({String id, bool asPro})>(
  (ref, k) => ref.watch(servicesProvider).catalog.requestMessages(k.id, asPro: k.asPro),
);

/// Las solicitudes que le llegan al profesional en su espacio activo.
final incomingRequestsProvider = FutureProvider.autoDispose<List<HireRequest>>(
  (ref) => ref.watch(servicesProvider).catalog.incoming(),
);

/// Su perfil público (null si nunca lo creó).
final myProProfileProvider = FutureProvider.autoDispose<ProProfile?>(
  (ref) => ref.watch(servicesProvider).catalog.myProfile(),
);

/// null mientras la API no publica el conteo (404).
final billingSummaryProvider = FutureProvider.autoDispose<BillingSummary?>((ref) async {
  try {
    return await ref.watch(servicesProvider).billing.summary();
  } on ApiException catch (e) {
    if (e.status == 404) return null;
    rethrow;
  }
});
