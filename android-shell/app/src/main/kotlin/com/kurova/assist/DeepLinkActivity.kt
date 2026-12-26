package com.kurova.assist

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.WebView.FindListener
import androidx.appcompat.app.AppCompatActivity

class DeepLinkActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val data = intent.data
        if (data == null) {
            finish()
            return
        }

        val scheme = data.scheme
        val host = data.host

        when {
            scheme == "whatsapp" || host == "wa.me" -> {
                val phoneNumber = data encodedFragment ?: ""
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$phoneNumber"))
                startActivity(intent)
            }
            scheme == "mailto" -> {
                val email = data encodedQueryParamsSegment ?: ""
                val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:$email"))
                startActivity(intent)
            }
            scheme == "tel" -> {
                val phoneNumber = data encodedFragment ?: ""
                val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phoneNumber"))
                startActivity(intent)
            }
            else -> {
                // Pass through to WebView or handle generically
                val intent2 = Intent(this, MainActivity::class.java).apply {
                    putExtra("deep_link", data.toString())
                }
                startActivity(intent2)
            }
        }

        finish()
    }
}