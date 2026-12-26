package com.kurova.assist

import android.service.voice.VoiceInteractionService
import android.util.Log

/**
 * KUROVA Voice Interaction Service
 * Handles voice commands and routes them to the appropriate processing
 */
class KurovaVoiceInteractionService : VoiceInteractionService() {

    private val TAG = "KurovaVoiceIS"

    override fun onCreate() {
        super.onCreate()
        Log.d(TAG, "Kurova Voice Interaction Service created")
    }

    override fun onDestroy() {
        super.onDestroy()
        Log.d(TAG, "Kurova Voice Interaction Service destroyed")
    }

    override fun onVoiceInteractionStarted() {
        super.onVoiceInteractionStarted()
        Log.d(TAG, "Kurova Voice interaction started")
    }

    override fun onVoiceInteractionStopped() {
        super.onVoiceInteractionStopped()
        Log.d(TAG, "Kurova Voice interaction stopped")
    }

    override fun onProcessAudio(sampleRateInHz: Int, audioData: ByteArray) {
        // Audio processing is handled via the session, not directly here
        super.onProcessAudio(sampleRateInHz, audioData)
    }
}