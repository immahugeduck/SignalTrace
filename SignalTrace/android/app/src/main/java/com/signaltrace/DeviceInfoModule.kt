package com.signaltrace

import android.app.ActivityManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Exposes real Android hardware, OS, memory, storage, and build-time config
 * constants plus lightweight SharedPreferences storage for speed-test history.
 */
class DeviceInfoModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = NAME

    override fun getConstants(): Map<String, Any> =
        mapOf(
            "OPENCELLID_API_KEY" to BuildConfig.OPENCELLID_API_KEY,
            "WIGLE_API_TOKEN" to BuildConfig.WIGLE_API_TOKEN,
            "SIGNALTRACE_API_BASE_URL" to BuildConfig.SIGNALTRACE_API_BASE_URL,
        )

    @ReactMethod
    fun getDeviceInfo(promise: Promise) {
        try {
            val context = reactApplicationContext
            val map = Arguments.createMap()

            map.putString("manufacturer", Build.MANUFACTURER ?: "Unknown")
            map.putString("brand", Build.BRAND ?: "Unknown")
            map.putString("model", Build.MODEL ?: "Unknown")
            map.putString("device", Build.DEVICE ?: "Unknown")
            map.putString("osName", "Android")
            map.putString("osVersion", Build.VERSION.RELEASE ?: "Unknown")
            map.putInt("apiLevel", Build.VERSION.SDK_INT)
            map.putString("securityPatch", Build.VERSION.SECURITY_PATCH ?: "Unknown")
            map.putBoolean("isPhysicalDevice", !isProbablyEmulator())

            val airplane = try {
                Settings.Global.getInt(
                    context.contentResolver,
                    Settings.Global.AIRPLANE_MODE_ON,
                    0,
                ) != 0
            } catch (_: Exception) {
                false
            }
            map.putBoolean("isAirplaneMode", airplane)

            val stat = StatFs(Environment.getDataDirectory().path)
            val totalStorage = stat.totalBytes
            val freeStorage = stat.availableBytes
            val usedStorage = (totalStorage - freeStorage).coerceAtLeast(0L)
            map.putDouble("totalStorageBytes", totalStorage.toDouble())
            map.putDouble("freeStorageBytes", freeStorage.toDouble())
            map.putDouble("usedStorageBytes", usedStorage.toDouble())

            val activityManager =
                context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            if (activityManager != null) {
                val memInfo = ActivityManager.MemoryInfo()
                activityManager.getMemoryInfo(memInfo)
                map.putDouble("totalRamBytes", memInfo.totalMem.toDouble())
                map.putDouble("availRamBytes", memInfo.availMem.toDouble())
            }

            promise.resolve(map)
        } catch (error: Exception) {
            promise.reject("DEVICE_INFO_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun isMapsApiKeyConfigured(promise: Promise) {
        try {
            val context = reactApplicationContext
            val appInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getApplicationInfo(
                    context.packageName,
                    PackageManager.ApplicationInfoFlags.of(PackageManager.GET_META_DATA.toLong()),
                )
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getApplicationInfo(
                    context.packageName,
                    PackageManager.GET_META_DATA,
                )
            }
            val key = appInfo.metaData?.getString("com.google.android.geo.API_KEY")?.trim().orEmpty()
            promise.resolve(key.isNotEmpty() && !key.startsWith("$" + "{"))
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun getStorageItem(key: String, promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            promise.resolve(prefs.getString(key, null))
        } catch (error: Exception) {
            promise.reject("STORAGE_READ_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun setStorageItem(key: String, value: String, promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(key, value).apply()
            promise.resolve(true)
        } catch (error: Exception) {
            promise.reject("STORAGE_WRITE_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun removeStorageItem(key: String, promise: Promise) {
        try {
            val prefs = reactApplicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().remove(key).apply()
            promise.resolve(true)
        } catch (error: Exception) {
            promise.reject("STORAGE_REMOVE_FAILED", error.message, error)
        }
    }

    private fun isProbablyEmulator(): Boolean {
        return Build.FINGERPRINT.startsWith("generic") ||
            Build.FINGERPRINT.startsWith("unknown") ||
            Build.MODEL.contains("google_sdk") ||
            Build.MODEL.contains("Emulator") ||
            Build.MODEL.contains("Android SDK built for x86") ||
            Build.MANUFACTURER.contains("Genymotion") ||
            (Build.BRAND.startsWith("generic") && Build.DEVICE.startsWith("generic")) ||
            Build.PRODUCT == "google_sdk"
    }

    companion object {
        const val NAME = "SignalTraceDeviceInfo"
        private const val PREFS_NAME = "signaltrace_prefs"
    }
}
