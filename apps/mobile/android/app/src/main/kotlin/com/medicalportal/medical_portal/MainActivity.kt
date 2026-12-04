package com.medicalportal.medical_portal

import android.content.Intent
import android.graphics.BitmapFactory
import android.media.ExifInterface
import android.view.WindowManager
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException

class MainActivity : FlutterActivity() {
    private val pickImageRequest = 8204
    private val pickPdfRequest = 8205
    private var imageResult: MethodChannel.Result? = null
    private var pdfResult: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        OfflineVault(applicationContext, flutterEngine.dartExecutor.binaryMessenger)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "medical_portal/local_ocr")
            .setMethodCallHandler { call, result ->
                if (call.method == "privateScreen") {
                    if (call.arguments == true) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
                    else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
                    result.success(null)
                    return@setMethodCallHandler
                }
                if (call.method == "pickSourceImage") {
                    if (imageResult != null) {
                        result.error("image_picker_busy", null, null)
                    } else {
                        imageResult = result
                        try {
                            startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                type = "image/*"
                                putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/jpeg", "image/png"))
                            }, pickImageRequest)
                        } catch (_: Exception) {
                            imageResult = null
                            result.error("image_picker_unavailable", null, null)
                        }
                    }
                    return@setMethodCallHandler
                }
                if (call.method == "pickSourcePdf") {
                    if (pdfResult != null) {
                        result.error("pdf_picker_busy", null, null)
                    } else {
                        pdfResult = result
                        try {
                            startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                type = "application/pdf"
                                putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                            }, pickPdfRequest)
                        } catch (_: Exception) {
                            pdfResult = null
                            result.error("pdf_picker_unavailable", null, null)
                        }
                    }
                    return@setMethodCallHandler
                }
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
                if (bounds.outWidth !in 1..12000 || bounds.outHeight !in 1..12000 ||
                    bounds.outMimeType !in setOf("image/jpeg", "image/png")) {
                    result.error("invalid_image", null, null)
                    return@setMethodCallHandler
                }
                val options = BitmapFactory.Options()
                while (maxOf(bounds.outWidth, bounds.outHeight) / options.inSampleSize.coerceAtLeast(1) > 3000) {
                    options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
                }
                val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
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

    @Deprecated("The provider result is forwarded by FlutterActivity")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == pickPdfRequest) {
            val result = pdfResult ?: return
            pdfResult = null
            if (resultCode != RESULT_OK) {
                result.success(null)
                return
            }
            Thread {
                try {
                    val uri = requireNotNull(data?.data)
                    require(uri.scheme == "content")
                    val input = requireNotNull(contentResolver.openInputStream(uri))
                    val bytes = input.use {
                        val output = ByteArrayOutputStream()
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            val count = it.read(buffer)
                            if (count == -1) break
                            require(output.size() + count <= 10 * 1024 * 1024)
                            output.write(buffer, 0, count)
                        }
                        output.toByteArray()
                    }
                    require(
                        bytes.size >= 8 &&
                            bytes[0] == 0x25.toByte() &&
                            bytes[1] == 0x50.toByte() &&
                            bytes[2] == 0x44.toByte() &&
                            bytes[3] == 0x46.toByte() &&
                            bytes[4] == 0x2D.toByte()
                    )
                    runOnUiThread { result.success(bytes) }
                } catch (_: Exception) {
                    runOnUiThread { result.error("invalid_pdf", null, null) }
                }
            }.start()
            return
        }
        if (requestCode != pickImageRequest) return
        val result = imageResult ?: return
        imageResult = null
        if (resultCode != RESULT_OK) {
            result.success(null)
            return
        }
        Thread {
            try {
                val uri = requireNotNull(data?.data)
                require(uri.scheme == "content")
                val input = requireNotNull(contentResolver.openInputStream(uri))
                val bytes = input.use {
                    val output = ByteArrayOutputStream()
                    val buffer = ByteArray(16 * 1024)
                    while (true) {
                        val count = it.read(buffer)
                        if (count == -1) break
                        require(output.size() + count <= 8 * 1024 * 1024)
                        output.write(buffer, 0, count)
                    }
                    output.toByteArray()
                }
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                require(bounds.outWidth in 1..12000 && bounds.outHeight in 1..12000 &&
                    bounds.outMimeType in setOf("image/jpeg", "image/png"))
                runOnUiThread { result.success(bytes) }
            } catch (_: Exception) {
                runOnUiThread { result.error("invalid_image", null, null) }
            }
        }.start()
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
