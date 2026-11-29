package com.chiasma.app.domain

import android.content.Context
import com.google.firebase.ai.ondevice.FirebaseAIOnDevice
import com.google.firebase.ai.ondevice.OnDeviceModelStatus
import com.google.firebase.ai.type.PublicPreviewAPI
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * NanoAvailability - checks real Gemini Nano (Android AICore) availability
 * via Firebase AI Logic On-Device SDK (firebase-ai-ondevice).
 */
object NanoAvailability {

    @OptIn(PublicPreviewAPI::class)
    suspend fun check(context: Context): Boolean = withContext(Dispatchers.IO) {
        try {
            when (FirebaseAIOnDevice.checkStatus()) {
                OnDeviceModelStatus.AVAILABLE -> true
                OnDeviceModelStatus.DOWNLOADABLE,
                OnDeviceModelStatus.DOWNLOADING,
                OnDeviceModelStatus.UNAVAILABLE -> false
            }
        } catch (_: Throwable) {
            false
        }
    }
}
