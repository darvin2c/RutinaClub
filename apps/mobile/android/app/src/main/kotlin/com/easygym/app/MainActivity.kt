package com.easygym.app

import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity

class MainActivity : FlutterActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Android 12+: el splash del sistema se quita de golpe en vez de desvanecerse. La pantalla
        // de arranque de la app dibuja el mismo logo en el mismo lugar, así que el paso no se nota;
        // con el fundido se veía un instante el logo tenue.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            splashScreen.setOnExitAnimationListener { view -> view.remove() }
        }
    }
}
