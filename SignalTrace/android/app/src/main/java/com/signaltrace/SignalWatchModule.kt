package com.signaltrace

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject

/**
 * JS bridge for the Background StingRay Watch foreground service.
 * Methods: startWatch, stopWatch, isWatching, syncBaseline, consumeBackgroundEvents.
 */
class SignalWatchModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = NAME

    @ReactMethod
    fun startWatch(promise: Promise) {
        try {
            if (!SignalWatchService.hasLocationPermission(reactContext)) {
                promise.reject("PERMISSION_DENIED", "Location permission is required to read the serving cell in the background")
                return
            }
            SignalWatchService.createChannels(reactContext)
            SignalWatchService.setEnabled(reactContext, true)
            val intent = Intent(reactContext, SignalWatchService::class.java)
                .setAction(SignalWatchService.ACTION_START)
            ContextCompat.startForegroundService(reactContext, intent)
            promise.resolve(true)
        } catch (error: Exception) {
            SignalWatchService.setEnabled(reactContext, false)
            promise.reject("WATCH_START_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun stopWatch(promise: Promise) {
        try {
            SignalWatchService.setEnabled(reactContext, false)
            reactContext.stopService(Intent(reactContext, SignalWatchService::class.java))
            promise.resolve(true)
        } catch (error: Exception) {
            promise.reject("WATCH_STOP_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun isWatching(promise: Promise) {
        try {
            val map = Arguments.createMap()
            val enabled = SignalWatchService.isEnabled(reactContext)
            map.putBoolean("watching", enabled && SignalWatchService.isRunning())
            map.putBoolean("enabled", enabled)
            map.putBoolean("notificationsAllowed", notificationsAllowed())
            val lastCheck = SignalWatchService.lastCheck(reactContext)
            if (lastCheck > 0L) map.putDouble("lastCheckAt", lastCheck.toDouble())
            promise.resolve(map)
        } catch (error: Exception) {
            promise.reject("WATCH_STATUS_FAILED", error.message, error)
        }
    }

    /**
     * The service reads the same SharedPreferences entry the JS baseline writes
     * (signaltrace.towerBaseline.v1), so this simply reports what the native
     * watch currently sees and makes sure notification channels exist.
     */
    @ReactMethod
    fun syncBaseline(promise: Promise) {
        try {
            SignalWatchService.createChannels(reactContext)
            val raw = SignalWatchService.prefs(reactContext).getString(SignalWatchService.KEY_BASELINE, null)
            var towers = 0
            var groups = 0
            if (raw != null) {
                val root = JSONObject(raw)
                towers = root.optJSONObject("towers")?.length() ?: 0
                groups = root.optJSONObject("groups")?.length() ?: 0
            }
            val map = Arguments.createMap()
            map.putInt("knownTowers", towers)
            map.putInt("groups", groups)
            promise.resolve(map)
        } catch (error: Exception) {
            promise.reject("BASELINE_SYNC_FAILED", error.message, error)
        }
    }

    /** Returns background-detected events (newest first) as a JSON array string and clears them. */
    @ReactMethod
    fun consumeBackgroundEvents(promise: Promise) {
        synchronized(SignalWatchService.BACKGROUND_EVENTS_LOCK) {
        try {
            val prefs = SignalWatchService.prefs(reactContext)
            val raw = prefs.getString(SignalWatchService.KEY_BACKGROUND_EVENTS, "[]") ?: "[]"
            // Validate before clearing so corrupt data is not silently lost mid-parse.
            val parsed = try {
                JSONArray(raw)
            } catch (_: Exception) {
                JSONArray()
            }
            prefs.edit().remove(SignalWatchService.KEY_BACKGROUND_EVENTS).commit()
            promise.resolve(parsed.toString())
        } catch (error: Exception) {
            promise.reject("BACKGROUND_EVENTS_FAILED", error.message, error)
        }
        }
    }

    private fun notificationsAllowed(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            val nm = androidx.core.app.NotificationManagerCompat.from(reactContext)
            return nm.areNotificationsEnabled()
        }
        return ContextCompat.checkSelfPermission(reactContext, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
    }

    companion object {
        const val NAME = "SignalTraceWatch"
    }
}
