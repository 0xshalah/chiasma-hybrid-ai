package com.chiasma.app

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.chiasma.app.capture.VoiceCaptureManager
import com.chiasma.app.ui.ChiasmaViewModel
import com.chiasma.app.ui.MainScreen
import com.chiasma.app.ui.theme.ChiasmaTheme
import com.google.firebase.Firebase
import com.google.firebase.appcheck.appCheck
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import com.google.firebase.initialize
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private val viewModel: ChiasmaViewModel by viewModels()
    private lateinit var voiceCaptureManager: VoiceCaptureManager

    private val audioPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) voiceCaptureManager.start()
    }

    private val cameraPreviewLauncher = registerForActivityResult(
        ActivityResultContracts.TakePicturePreview(),
    ) { bitmap ->
        if (bitmap != null) {
            viewModel.onWhiteboardBitmapCaptured(bitmap)
        }
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) cameraPreviewLauncher.launch(null)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        initFirebaseAppCheck()

        voiceCaptureManager = VoiceCaptureManager(this)

        lifecycleScope.launch {
            voiceCaptureManager.state.collect { captureState ->
                when (captureState) {
                    is VoiceCaptureManager.CaptureState.Result -> {
                        viewModel.onVoiceTranscriptCaptured(captureState.scrubbed)
                    }
                    is VoiceCaptureManager.CaptureState.Error -> {
                        if (captureState.message.contains("Network", ignoreCase = true)) {
                            viewModel.onVoiceOfflinePlaceholder()
                        }
                    }
                    else -> Unit
                }
            }
        }

        setContent {
            ChiasmaTheme {
                val stage by viewModel.stage.collectAsState()
                val friction by viewModel.frictionScore.collectAsState()
                val recentNodes by viewModel.recentNodes.collectAsState()
                val pendingCount by viewModel.pendingCount.collectAsState()

                MainScreen(
                    stage = stage,
                    friction = friction,
                    recentNodes = recentNodes,
                    pendingCount = pendingCount,
                    onCaptureVoice = { requestVoiceCapture() },
                    onScanBoard = { requestWhiteboardScan() },
                )
            }
        }
    }

    private fun initFirebaseAppCheck() {
        try {
            Firebase.initialize(context = this)
            if (BuildConfig.DEBUG) {
                val debugFactoryClass = Class.forName(
                    "com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory",
                )
                val getInstance = debugFactoryClass.getMethod("getInstance")
                val factory = getInstance.invoke(null)
                    as com.google.firebase.appcheck.AppCheckProviderFactory
                Firebase.appCheck.installAppCheckProviderFactory(factory)
            } else {
                Firebase.appCheck.installAppCheckProviderFactory(
                    PlayIntegrityAppCheckProviderFactory.getInstance(),
                )
            }
        } catch (_: Throwable) {
            // App continues safely when google-services.json is not yet configured
        }
    }

    private fun requestVoiceCapture() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED
        ) {
            voiceCaptureManager.start()
        } else {
            audioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    private fun requestWhiteboardScan() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            == PackageManager.PERMISSION_GRANTED
        ) {
            cameraPreviewLauncher.launch(null)
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        voiceCaptureManager.stop()
    }
}
