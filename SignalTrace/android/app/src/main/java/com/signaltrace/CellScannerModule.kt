package com.signaltrace

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.telephony.CellInfo
import android.telephony.CellInfoCdma
import android.telephony.CellInfoGsm
import android.telephony.CellInfoLte
import android.telephony.CellInfoNr
import android.telephony.CellInfoWcdma
import android.telephony.CellSignalStrengthNr
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Exposes visible cell towers (serving + neighboring) from Android's
 * TelephonyManager to JavaScript. Values that a given radio does not report
 * are simply omitted from the returned map.
 */
class CellScannerModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = NAME

    @ReactMethod
    fun getCellInfo(promise: Promise) {
        val context = reactApplicationContext
        if (!hasLocationPermission(context)) {
            promise.reject("PERMISSION_DENIED", "ACCESS_FINE_LOCATION is required to read cell info")
            return
        }

        val telephonyManager =
            context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
        if (telephonyManager == null) {
            promise.reject("NO_TELEPHONY", "TelephonyManager unavailable on this device")
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val settled = AtomicBoolean(false)
            val handler = Handler(Looper.getMainLooper())
            val timeoutRunnable = Runnable {
                if (!settled.compareAndSet(false, true)) return@Runnable
                promise.resolve(encodeCellInfoList(safeAllCellInfo(telephonyManager)))
            }
            try {
                handler.postDelayed(timeoutRunnable, CELL_UPDATE_TIMEOUT_MS)
                telephonyManager.requestCellInfoUpdate(
                    context.mainExecutor,
                    object : TelephonyManager.CellInfoCallback() {
                        override fun onCellInfo(cellInfo: MutableList<CellInfo>) {
                            if (!settled.compareAndSet(false, true)) return
                            handler.removeCallbacks(timeoutRunnable)
                            val list = if (cellInfo.isNotEmpty()) {
                                cellInfo
                            } else {
                                safeAllCellInfo(telephonyManager)
                            }
                            promise.resolve(encodeCellInfoList(list))
                        }

                        override fun onError(errorCode: Int, detail: Throwable?) {
                            if (!settled.compareAndSet(false, true)) return
                            handler.removeCallbacks(timeoutRunnable)
                            promise.resolve(encodeCellInfoList(safeAllCellInfo(telephonyManager)))
                        }
                    },
                )
                return
            } catch (_: SecurityException) {
                handler.removeCallbacks(timeoutRunnable)
                if (!settled.compareAndSet(false, true)) return
            } catch (_: Exception) {
                handler.removeCallbacks(timeoutRunnable)
                if (!settled.compareAndSet(false, true)) return
            }
        }

        try {
            promise.resolve(encodeCellInfoList(safeAllCellInfo(telephonyManager)))
        } catch (error: SecurityException) {
            promise.reject("PERMISSION_DENIED", error.message, error)
        } catch (error: Exception) {
            promise.reject("SCAN_FAILED", error.message, error)
        }
    }

    private fun safeAllCellInfo(telephonyManager: TelephonyManager): List<CellInfo> =
        try {
            telephonyManager.allCellInfo ?: emptyList()
        } catch (_: SecurityException) {
            emptyList()
        }

    private fun encodeCellInfoList(cellInfoList: List<CellInfo>): WritableArray {
        val result = Arguments.createArray()

        // Drop unavailable / identity-less entries, then keep one row per distinct
        // cell or sector (allCellInfo can repeat cached neighbor rows).
        val mapped = LinkedHashMap<String, WritableMap>()
        for (info in cellInfoList) {
            val map = mapCellInfo(info) ?: continue
            if (!isUsableCell(map)) continue
            val key = cellKey(map)
            val existing = mapped[key]
            // Prefer the registered (serving) copy when the same cell appears twice.
            if (existing == null || (!existing.getBoolean("registered") && map.getBoolean("registered"))) {
                mapped[key] = map
            }
        }

        val neighborCount = mapped.values.count { !it.getBoolean("registered") }
        for (map in mapped.values) {
            map.putInt("neighboringCellCount", neighborCount)
            result.pushMap(map)
        }
        return result
    }

    private fun hasKey(map: WritableMap, key: String): Boolean =
        map.hasKey(key) && !map.isNull(key)

    /** Usable = identifies a real cell, or reports a known radio with a measured signal. */
    private fun isUsableCell(map: WritableMap): Boolean {
        val identity = listOf("cid", "pci", "arfcn", "lac", "tac").any { hasKey(map, it) }
        if (identity) return true
        val signal = listOf("rsrp", "rssi", "rsrq", "sinr").any { hasKey(map, it) }
        return signal && map.getString("radioType") != null
    }

    /** LTE/GSM/WCDMA/CDMA ids are Int; NR NCI is Double. */
    private fun numberString(map: WritableMap, key: String): String =
        try {
            map.getInt(key).toString()
        } catch (_: Exception) {
            try {
                map.getDouble(key).toLong().toString()
            } catch (_: Exception) {
                "?"
            }
        }

    private fun cellKey(map: WritableMap): String {
        fun v(key: String): String =
            if (!hasKey(map, key)) "?" else numberString(map, key)
        val op = "${v("mcc")}-${v("mnc")}"
        if (hasKey(map, "cid")) return "$op|cid:${v("cid")}"
        val area = if (hasKey(map, "tac")) v("tac") else v("lac")
        return "$op|${map.getString("radioType")}|pci:${v("pci")}|arfcn:${v("arfcn")}|area:$area|${map.getBoolean("registered")}"
    }

    private fun mapCellInfo(info: CellInfo): WritableMap? {
        val map = Arguments.createMap()
        map.putBoolean("registered", info.isRegistered)

        when (info) {
            is CellInfoLte -> {
                map.putString("radioType", "LTE")
                val id = info.cellIdentity
                val signal = info.cellSignalStrength
                putIfValid(map, "mcc", id.mccString?.toIntOrNull())
                putIfValid(map, "mnc", id.mncString?.toIntOrNull())
                putIfValid(map, "tac", id.tac)
                putIfValid(map, "cid", id.ci)
                putIfValid(map, "pci", id.pci)
                putIfValid(map, "arfcn", id.earfcn)
                putIfValid(map, "rsrp", signal.rsrp)
                putIfValid(map, "rsrq", signal.rsrq)
                putIfValid(map, "rssi", signal.dbm)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    putIfValid(map, "sinr", signal.rssnr)
                }
            }

            is CellInfoWcdma -> {
                map.putString("radioType", "WCDMA")
                val id = info.cellIdentity
                putIfValid(map, "mcc", id.mccString?.toIntOrNull())
                putIfValid(map, "mnc", id.mncString?.toIntOrNull())
                putIfValid(map, "lac", id.lac)
                putIfValid(map, "cid", id.cid)
                putIfValid(map, "arfcn", id.uarfcn)
                putIfValid(map, "rssi", info.cellSignalStrength.dbm)
            }

            is CellInfoGsm -> {
                map.putString("radioType", "GSM")
                val id = info.cellIdentity
                putIfValid(map, "mcc", id.mccString?.toIntOrNull())
                putIfValid(map, "mnc", id.mncString?.toIntOrNull())
                putIfValid(map, "lac", id.lac)
                putIfValid(map, "cid", id.cid)
                putIfValid(map, "arfcn", id.arfcn)
                putIfValid(map, "rssi", info.cellSignalStrength.dbm)
            }

            is CellInfoCdma -> {
                map.putString("radioType", "CDMA")
                val id = info.cellIdentity
                putIfValid(map, "mnc", id.systemId)
                putIfValid(map, "lac", id.networkId)
                putIfValid(map, "cid", id.basestationId)
                putIfValid(map, "rssi", info.cellSignalStrength.dbm)
            }

            else -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && info is CellInfoNr) {
                    map.putString("radioType", "NR")
                    val id = info.cellIdentity as? android.telephony.CellIdentityNr
                    val signal = info.cellSignalStrength as? CellSignalStrengthNr
                    if (id != null) {
                        putIfValid(map, "mcc", id.mccString?.toIntOrNull())
                        putIfValid(map, "mnc", id.mncString?.toIntOrNull())
                        putIfValid(map, "tac", id.tac)
                        putIfValid(map, "pci", id.pci)
                        putIfValid(map, "arfcn", id.nrarfcn)
                        if (id.nci != CellInfo.UNAVAILABLE_LONG) {
                            map.putDouble("cid", id.nci.toDouble())
                        }
                    }
                    if (signal != null) {
                        putIfValid(map, "rsrp", signal.ssRsrp)
                        putIfValid(map, "rsrq", signal.ssRsrq)
                        putIfValid(map, "sinr", signal.ssSinr)
                        putIfValid(map, "rssi", signal.dbm)
                    }
                } else {
                    return null
                }
            }
        }

        return map
    }

    private fun putIfValid(map: WritableMap, key: String, value: Int?) {
        if (value != null && value != CellInfo.UNAVAILABLE && value != Int.MAX_VALUE) {
            map.putInt(key, value)
        }
    }

    private fun hasLocationPermission(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    companion object {
        const val NAME = "SignalTraceCellScanner"
        private const val CELL_UPDATE_TIMEOUT_MS = 2_500L
    }
}
