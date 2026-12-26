package com.kurova.assist

import android.media.session.VoiceInteractionSession
import android.media.session.VoiceInteractionSessionService
import android.os.Bundle
import android.util.Log

/**
 * KUROVA Voice Interaction Session Service
 * Handles voice interaction sessions and launches MainActivity with voice mode
 */
class KurovaVoiceInteractionSessionService : VoiceInteractionSessionService() {

    private val TAG = "KurovaVoiceSessionIS"

    override fun onCreateSession(session: VoiceInteractionSession?): Boolean {
        session?.isPeekMode = false
        Log.d(TAG, "Kurova Voice Interaction Session created")
        return true
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        Log.d(TAG, "Kurova Voice Interaction new intent received")
    }

    override fun onSessionEnded(int resultCode: Int, Bundle extras?) {
        super.onSessionEnded(resultCode, extras)
        Log.d(TAG, "Kurova Voice Interaction session ended: $resultCode")
    }

    override fun onProcessAudio(
        session: VoiceInteractionSession?,
        sampleRateInHz: Int,
        audioData: ByteArray
    ) {
        super.onProcessAudio(session, sampleRateInHz, audioData)
    }

    /**
     * Launches MainActivity with voice mode enabled via intent extra
     * This is called when the user confirms a voice command
     */
    fun launchMainActivityWithVoiceMode() {
        val intent = android.content.Intent(this, MainActivity::class.java)
        intent.setFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        intent.putExtra("extra_voice_mode", true)
        startActivity(intent)
    }
}