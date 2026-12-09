package com.rutinaclub.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Android 12+: el splash del sistema se quita de golpe en vez de desvanecerse. La pantalla
        // de arranque de la app dibuja el mismo logo en el mismo lugar, así que el paso no se nota;
        // con el fundido se veía un instante el logo tenue.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            splashScreen.setOnExitAnimationListener { view -> view.remove() }
        }
        createAvisosChannel()
    }

    /** El canal de los avisos push (la API los manda con channel_id "avisos"). */
    private fun createAvisosChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel("avisos", "Avisos", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Mensajes de tu entrenador, tu plan, check-ins y recordatorios."
        }
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Si la persona negó los avisos, la app la lleva directo a sus ajustes de notificaciones.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "rutinaclub/avisos").setMethodCallHandler { call, result ->
            when (call.method) {
                "openSettings" -> {
                    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                    } else {
                        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).setData(android.net.Uri.fromParts("package", packageName, null))
                    }
                    startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    result.success(true)
                }
                else -> result.notImplemented()
            }
        }
    }
}
