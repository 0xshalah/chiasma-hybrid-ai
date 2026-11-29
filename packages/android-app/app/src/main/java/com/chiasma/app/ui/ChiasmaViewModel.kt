package com.chiasma.app.ui

import android.app.Application
import android.graphics.Bitmap
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import com.chiasma.app.capture.WhiteboardCaptureManager
import com.chiasma.app.data.ContextNode
import com.chiasma.app.data.FirestoreRepository
import com.chiasma.app.data.FrictionScore
import com.chiasma.app.data.LocalDatabase
import com.chiasma.app.data.PendingContextNode
import com.chiasma.app.domain.ContextPacketBuilder
import com.chiasma.app.domain.HybridAiClient
import com.chiasma.app.domain.NanoAvailability
import com.chiasma.app.domain.PiiScrubber
import com.chiasma.app.sync.ConnectivityMonitor
import com.chiasma.app.sync.SyncWorker
import com.chiasma.app.ui.components.ExtensionStage
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import java.util.UUID

class ChiasmaViewModel(application: Application) : AndroidViewModel(application) {

    companion object {
        private const val DEFAULT_USER_ID = "chiasma-default-user"
        private const val SYNC_WORK_NAME = "chiasma_pending_sync"
    }

    private val db = LocalDatabase.getInstance(application)
    private val pendingDao = db.pendingNodeDao()
    private val firestoreRepository = FirestoreRepository()
    private val hybridAiClient = HybridAiClient()
    private val connectivityMonitor = ConnectivityMonitor(application)
    private val whiteboardManager = WhiteboardCaptureManager()

    private val _stage = MutableStateFlow(ExtensionStage.IDLE)
    val stage: StateFlow<ExtensionStage> = _stage.asStateFlow()

    private val _hasNano = MutableStateFlow(false)
    val hasNano: StateFlow<Boolean> = _hasNano.asStateFlow()

    private val _threshold = MutableStateFlow(HybridAiClient.DEFAULT_THRESHOLD)
    val threshold: StateFlow<Double> = _threshold.asStateFlow()

    private val _isOnline = MutableStateFlow(true)
    val isOnline: StateFlow<Boolean> = _isOnline.asStateFlow()

    val pendingCount: StateFlow<Int> = pendingDao.count()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)

    val recentNodes: StateFlow<List<ContextNode>> = firestoreRepository
        .getRecentNodes(DEFAULT_USER_ID)
        .catch { emit(emptyList()) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val frictionScore: StateFlow<FrictionScore?> = firestoreRepository
        .getFrictionScore(DEFAULT_USER_ID)
        .catch { emit(null) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    init {
        viewModelScope.launch {
            _hasNano.value = NanoAvailability.check(getApplication())
        }
        viewModelScope.launch {
            _threshold.value = hybridAiClient.fetchFrictionThreshold()
        }
        viewModelScope.launch {
            connectivityMonitor.isOnline
                .catch { emit(false) }
                .collect { online ->
                    _isOnline.value = online
                    if (online) enqueueSync()
                }
        }
    }

    fun onVoiceTranscriptCaptured(scrubbedTranscript: String) {
        viewModelScope.launch {
            persistCapturedText(scrubbedTranscript, source = "voice-memo")
        }
    }

    fun onVoiceOfflinePlaceholder() {
        viewModelScope.launch {
            persistCapturedText(
                "[voice memo pending transcription]",
                source = "voice-memo-offline",
                forceOfflineQueue = true,
            )
        }
    }

    fun onWhiteboardBitmapCaptured(bitmap: Bitmap) {
        viewModelScope.launch {
            _stage.value = ExtensionStage.SCRUBBING
            when (val result = whiteboardManager.recognizeText(bitmap)) {
                is WhiteboardCaptureManager.RecognitionResult.Success -> {
                    persistCapturedText(result.scrubbed, source = "whiteboard-ocr")
                }
                is WhiteboardCaptureManager.RecognitionResult.Empty,
                is WhiteboardCaptureManager.RecognitionResult.Failure -> {
                    _stage.value = ExtensionStage.IDLE
                }
            }
        }
    }

    private suspend fun persistCapturedText(
        rawText: String,
        source: String,
        forceOfflineQueue: Boolean = false,
    ) {
        _stage.value = ExtensionStage.SCRUBBING
        val safeText = PiiScrubber.scrub(rawText).redacted

        _stage.value = ExtensionStage.DISTILLING
        val packet = ContextPacketBuilder.build(safeText, source, "android-app")

        _stage.value = ExtensionStage.ROUTING
        val currentFriction = frictionScore.value?.value?.toDouble() ?: 0.0
        val useCloud = !_hasNano.value || currentFriction >= _threshold.value
        val hemisphere = if (useCloud) "system2" else "system1"
        val now = Instant.now().toString()
        val nodeId = UUID.randomUUID().toString()

        val node = ContextNode(
            id = nodeId,
            userId = DEFAULT_USER_ID,
            packet = packet,
            hemisphere = hemisphere,
            surface = "android-app",
            pending = !_isOnline.value || forceOfflineQueue,
            createdAt = now,
            syncedAt = null,
        )

        if (!forceOfflineQueue && _isOnline.value) {
            val writeResult = firestoreRepository.saveContextNode(node)
            if (writeResult.isFailure) {
                queuePendingNode(node)
            }
        } else {
            queuePendingNode(node)
        }

        if (useCloud && _isOnline.value) {
            _stage.value = ExtensionStage.CLOUD
            hybridAiClient.synthesize(packet, recentNodes.value, preferOnDevice = _hasNano.value)
        }

        _stage.value = ExtensionStage.IDLE
    }

    private suspend fun queuePendingNode(node: ContextNode) {
        val entitiesJson = "[" + node.packet.entities.joinToString(",") { "\"${it.replace("\"", "\\\"")}\"" } + "]"
        pendingDao.insert(
            PendingContextNode(
                id = node.id,
                userId = node.userId,
                summary = node.packet.summary,
                entitiesJson = entitiesJson,
                source = node.packet.source,
                surface = node.surface,
                tokenCount = node.packet.tokenCount,
                hemisphere = node.hemisphere,
                createdAt = node.createdAt,
                packetTimestamp = node.packet.timestamp,
            ),
        )
        enqueueSync()
    }

    private fun enqueueSync() {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val request = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(getApplication()).enqueueUniqueWork(
            SYNC_WORK_NAME,
            ExistingWorkPolicy.KEEP,
            request,
        )
    }

    override fun onCleared() {
        super.onCleared()
        whiteboardManager.close()
    }
}
