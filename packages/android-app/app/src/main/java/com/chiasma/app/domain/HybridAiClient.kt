package com.chiasma.app.domain

import com.chiasma.app.data.ContextNode
import com.chiasma.app.data.ContextPacket
import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.InferenceMode
import com.google.firebase.ai.type.OnDeviceConfig
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.remoteconfig.remoteConfig
import kotlinx.coroutines.tasks.await

/**
 * HybridAiClient - bridges Firebase Remote Config + Firebase AI Logic Hybrid Inference
 * (Gemini Nano on-device via PREFER_ON_DEVICE and Cloud Gemini via ONLY_IN_CLOUD).
 */
class HybridAiClient {

    companion object {
        const val DEFAULT_THRESHOLD = 0.75
        const val DEFAULT_CLOUD_MODEL = "gemini-2.0-flash"
    }

    suspend fun fetchFrictionThreshold(): Double {
        return try {
            val rc = Firebase.remoteConfig
            rc.setDefaultsAsync(
                mapOf(
                    "friction_escalation_threshold" to DEFAULT_THRESHOLD,
                    "cloud_model" to DEFAULT_CLOUD_MODEL,
                ),
            ).await()
            rc.fetchAndActivate().await()
            val value = rc.getDouble("friction_escalation_threshold")
            if (value in 0.01..1.0) value else DEFAULT_THRESHOLD
        } catch (_: Throwable) {
            DEFAULT_THRESHOLD
        }
    }

    suspend fun fetchCloudModel(): String {
        return try {
            val rc = Firebase.remoteConfig
            val name = rc.getString("cloud_model")
            name.ifBlank { DEFAULT_CLOUD_MODEL }
        } catch (_: Throwable) {
            DEFAULT_CLOUD_MODEL
        }
    }

    @OptIn(PublicPreviewAPI::class)
    suspend fun synthesize(
        packet: ContextPacket,
        recentNodes: List<ContextNode>,
        preferOnDevice: Boolean = true,
    ): Result<String> {
        val safeSummary = PiiScrubber.scrub(packet.summary).redacted
        if (PiiScrubber.containsPii(safeSummary)) {
            return Result.failure(SecurityException("PII detected after scrubbing - inference blocked"))
        }

        return try {
            val cloudModel = fetchCloudModel()
            val mode = if (preferOnDevice) InferenceMode.PREFER_ON_DEVICE else InferenceMode.ONLY_IN_CLOUD
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = cloudModel,
                onDeviceConfig = OnDeviceConfig(mode = mode),
            )

            val historyText = recentNodes.take(5).joinToString("\n") { node ->
                "- [${node.surface}] ${PiiScrubber.scrub(node.packet.summary).redacted}"
            }
            val prompt = buildString {
                appendLine("You are CHIASMA Hybrid AI. Provide a concise synthesis (<=3 bullets).")
                appendLine("Active packet (${packet.source}): $safeSummary")
                if (historyText.isNotBlank()) {
                    appendLine("Recent cross-device nodes:")
                    appendLine(historyText)
                }
            }

            val response = model.generateContent(prompt)
            Result.success(response.text.orEmpty().ifBlank { "No synthesis returned." })
        } catch (e: Throwable) {
            Result.failure(e)
        }
    }
}
