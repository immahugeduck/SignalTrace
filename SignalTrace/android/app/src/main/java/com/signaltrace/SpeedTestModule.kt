package com.signaltrace

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Native speed-test transfers for speed.cloudflare.com.
 *
 * Why native: React Native's XMLHttpRequest buffers the whole download (as a blob file or a
 * decoded JS string) and the JS stall watchdog depends on progress events reaching JS.
 * Here the response is streamed straight into a tiny 16 KB buffer and discarded, so a 25 MB
 * download never lands in the JS/Hermes heap. Real connect/read timeouts, the Referer that
 * speed.cloudflare.com requires for some download sizes, progress events, and instant cancel.
 */
class SpeedTestModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private class Transfer {
        val cancelled = AtomicBoolean(false)
        @Volatile
        var connection: HttpURLConnection? = null
    }

    private val transfers = ConcurrentHashMap<String, Transfer>()
    private val executor = Executors.newCachedThreadPool()

    override fun getName(): String = NAME

    override fun invalidate() {
        transfers.values.forEach { cancelTransfer(it) }
        transfers.clear()
        executor.shutdownNow()
        super.invalidate()
    }

    /**
     * Runs one real HTTP transfer.
     * method: "GET" (download / latency) or "POST" (upload of [uploadBytes] generated natively).
     * Resolves { bytes, ms, status, ttfbMs }. Rejects with CANCELLED, TIMEOUT, STALLED, HTTP_<code>, or NETWORK.
     */
    @ReactMethod
    fun runTransfer(
        id: String,
        method: String,
        url: String,
        uploadBytes: Double,
        connectTimeoutMs: Double,
        readTimeoutMs: Double,
        overallTimeoutMs: Double,
        promise: Promise,
    ) {
        val transfer = Transfer()
        transfers[id]?.let { cancelTransfer(it) }
        transfers[id] = transfer
        executor.execute {
            val started = System.nanoTime()
            var conn: HttpURLConnection? = null
            try {
                conn = URL(url).openConnection() as HttpURLConnection
                transfer.connection = conn
                if (transfer.cancelled.get()) {
                    throw CancelledException()
                }
                conn.connectTimeout = connectTimeoutMs.toInt().coerceAtLeast(1000)
                conn.readTimeout = readTimeoutMs.toInt().coerceAtLeast(1000)
                conn.useCaches = false
                conn.instanceFollowRedirects = true
                conn.setRequestProperty("Cache-Control", "no-store")
                // speed.cloudflare.com answers HTTP 403 for some __down sizes (~11-19 MB)
                // unless the request carries a Referer/Origin from speed.cloudflare.com.
                conn.setRequestProperty("Referer", "https://speed.cloudflare.com/")
                conn.setRequestProperty("Origin", "https://speed.cloudflare.com")
                conn.setRequestProperty("Accept-Encoding", "identity")

                val isUpload = method.equals("POST", ignoreCase = true)
                var uploaded = 0L
                if (isUpload) {
                    val size = uploadBytes.toLong().coerceAtLeast(0L)
                    conn.requestMethod = "POST"
                    conn.doOutput = true
                    conn.setRequestProperty("Content-Type", "application/octet-stream")
                    conn.setFixedLengthStreamingMode(size)
                    val chunk = ByteArray(BUFFER_SIZE) { 'x'.code.toByte() }
                    conn.outputStream.use { out ->
                        var remaining = size
                        var lastEmit = 0L
                        while (remaining > 0) {
                            checkLimits(transfer, started, overallTimeoutMs)
                            val n = minOf(remaining, chunk.size.toLong()).toInt()
                            out.write(chunk, 0, n)
                            remaining -= n
                            uploaded += n
                            val now = System.nanoTime()
                            if (now - lastEmit > PROGRESS_INTERVAL_NS || remaining == 0L) {
                                emitProgress(id, uploaded)
                                lastEmit = now
                            }
                        }
                        out.flush()
                    }
                } else {
                    conn.requestMethod = "GET"
                }

                val status = conn.responseCode
                val ttfbMs = (System.nanoTime() - started) / 1_000_000.0
                if (status < 200 || status >= 300) {
                    promise.reject("HTTP_$status", "HTTP $status from " + URL(url).host)
                    return@execute
                }

                var downloaded = 0L
                if (!isUpload) {
                    val buffer = ByteArray(BUFFER_SIZE)
                    conn.inputStream.use { input ->
                        var lastEmit = 0L
                        while (true) {
                            checkLimits(transfer, started, overallTimeoutMs)
                            val n = input.read(buffer)
                            if (n < 0) break
                            downloaded += n
                            val now = System.nanoTime()
                            if (now - lastEmit > PROGRESS_INTERVAL_NS) {
                                emitProgress(id, downloaded)
                                lastEmit = now
                            }
                        }
                    }
                    emitProgress(id, downloaded)
                } else {
                    // Drain the (small) response so the connection completes cleanly.
                    try {
                        conn.inputStream.use { input ->
                            val buffer = ByteArray(BUFFER_SIZE)
                            while (input.read(buffer) >= 0) {
                                checkLimits(transfer, started, overallTimeoutMs)
                            }
                        }
                    } catch (e: IOException) {
                        if (transfer.cancelled.get()) throw CancelledException()
                        // Response body read errors after a 2xx status are non-fatal for upload sizing.
                    }
                }

                val ms = (System.nanoTime() - started) / 1_000_000.0
                val map = Arguments.createMap()
                map.putDouble("bytes", (if (isUpload) uploaded else downloaded).toDouble())
                map.putDouble("ms", ms)
                map.putDouble("ttfbMs", ttfbMs)
                map.putInt("status", status)
                promise.resolve(map)
            } catch (e: CancelledException) {
                promise.reject("CANCELLED", "Cancelled")
            } catch (e: OverallTimeoutException) {
                promise.reject("TIMEOUT", "Transfer exceeded " + (overallTimeoutMs / 1000).toInt() + " s")
            } catch (e: SocketTimeoutException) {
                if (transfer.cancelled.get()) {
                    promise.reject("CANCELLED", "Cancelled")
                } else {
                    promise.reject("STALLED", "Timed out waiting for data: " + (e.message ?: "socket timeout"))
                }
            } catch (e: IOException) {
                if (transfer.cancelled.get()) {
                    promise.reject("CANCELLED", "Cancelled")
                } else {
                    promise.reject("NETWORK", (e.javaClass.simpleName + ": " + (e.message ?: "network error")))
                }
            } catch (e: Exception) {
                promise.reject("NETWORK", (e.javaClass.simpleName + ": " + (e.message ?: "error")))
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {
                }
                transfers.remove(id, transfer)
            }
        }
    }

    @ReactMethod
    fun cancel(id: String, promise: Promise) {
        val t = transfers[id]
        if (t != null) {
            cancelTransfer(t)
        }
        promise.resolve(t != null)
    }

    @ReactMethod
    fun cancelAll(promise: Promise) {
        transfers.values.forEach { cancelTransfer(it) }
        promise.resolve(true)
    }

    private fun cancelTransfer(t: Transfer) {
        t.cancelled.set(true)
        val c = t.connection
        if (c != null) {
            // disconnect() unblocks a thread stuck in read()/write().
            Thread { try { c.disconnect() } catch (_: Exception) {} }.start()
        }
    }

    private fun checkLimits(t: Transfer, started: Long, overallTimeoutMs: Double) {
        if (t.cancelled.get()) throw CancelledException()
        if (overallTimeoutMs > 0 && (System.nanoTime() - started) / 1_000_000.0 > overallTimeoutMs) {
            throw OverallTimeoutException()
        }
    }

    private fun emitProgress(id: String, loaded: Long) {
        if (!reactApplicationContext.hasActiveReactInstance()) return
        val map = Arguments.createMap()
        map.putString("id", id)
        map.putDouble("loaded", loaded.toDouble())
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(PROGRESS_EVENT, map)
    }

    private class CancelledException : Exception()
    private class OverallTimeoutException : Exception()

    // Required so NativeEventEmitter works without warnings on the JS side.
    @ReactMethod fun addListener(eventName: String) = Unit

    @ReactMethod fun removeListeners(count: Int) = Unit

    companion object {
        const val NAME = "SignalTraceSpeedTest"
        const val PROGRESS_EVENT = "SignalTraceSpeedProgress"
        private const val BUFFER_SIZE = 16 * 1024
        private const val PROGRESS_INTERVAL_NS = 100_000_000L
    }
}
