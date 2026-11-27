package com.medicalportal.medical_portal

import android.content.pm.ApplicationInfo
import android.graphics.BitmapFactory
import android.media.ExifInterface
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayInputStream
import java.io.IOException

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) == 0) return

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "medical_portal/local_ocr")
            .setMethodCallHandler { call, result ->
                if (call.method != "readPrintedText") {
                    result.notImplemented()
                    return@setMethodCallHandler
                }
                val bytes = call.arguments as? ByteArray
                if (bytes == null || bytes.size > 8 * 1024 * 1024) {
                    result.error("invalid_image", null, null)
                    return@setMethodCallHandler
                }

                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                if (bounds.outWidth !in 1..3000 || bounds.outHeight !in 1..3000 ||
                    bounds.outMimeType !in setOf("image/jpeg", "image/png")) {
                    result.error("invalid_image", null, null)
                    return@setMethodCallHandler
                }
                val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                if (bitmap == null) {
                    result.error("invalid_image", null, null)
                    return@setMethodCallHandler
                }

                val rotation = if (bounds.outMimeType == "image/jpeg") jpegRotation(bytes) else 0
                val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
                recognizer.process(InputImage.fromBitmap(bitmap, rotation)).addOnCompleteListener { task ->
                    recognizer.close()
                    bitmap.recycle()
                    if (task.isSuccessful) {
                        result.success(task.result.text)
                    } else {
                        result.error("ocr_failed", null, null)
                    }
                }
            }
    }

    private fun jpegRotation(bytes: ByteArray): Int {
        val orientation = try {
            ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(
                ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL
            )
        } catch (_: IOException) {
            ExifInterface.ORIENTATION_NORMAL
        }
        return when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90
            ExifInterface.ORIENTATION_ROTATE_180 -> 180
            ExifInterface.ORIENTATION_ROTATE_270 -> 270
            else -> 0
        }
    }
}
