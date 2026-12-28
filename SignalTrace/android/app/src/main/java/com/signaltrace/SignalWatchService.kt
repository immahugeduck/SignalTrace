package com.signaltrace

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.telephony.CellInfo
import android.telephony.CellInfoCdma
import android.telephony.CellInfoGsm
import android.telephony.CellInfoLte
import android.telephony.CellInfoNr
import android.telephony.CellInfoWcdma
import android.telephony.TelephonyManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Foreground service that keeps watching the real serving cell while the app is
 * closed or the screen is off. It only runs after the user turns on
 * "Background Watch". Every reading comes from Android's TelephonyManager;
 * nothing is simulated. Detected anomalies are posted as local notifications
 * and persisted so the JS Alerts log can merge them when the app opens.
 */
class SignalWatchService : Service() {

    private lateinit var thread: HandlerThread
    private lateinit var handler: Handler
    private val executor = Executors.newSingleThreadExecutor()
    private val pollInFlight = AtomicBoolean(false)

    private var previous: Serving? = null
    private var sawModernRadio = false
    private var lastServingLabel: String? = null

    private val tick = object : Runnable {
        override fun run() {
            poll()
            handler.postDelayed(this, POLL_INTERVAL_MS)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createChannels(this)
        thread = HandlerThread("SignalTraceWatch").apply { start() }
        handler = Handler(thread.looper)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            setEnabled(this, false)
            stopWatch()
            return START_NOT_STICKY
        }

        // A system restart (null intent) only continues if the user left the watch on.
        if (!isEnabled(this)) {
            stopWatch()
            return START_NOT_STICKY
        }

        if (!hasLocationPermission(this)) {
            setEnabled(this, false)
            stopWatch()
            return START_NOT_STICKY
        }

        try {
            startInForeground(buildStatusNotification(lastServingLabel))
        } catch (_: Exception) {
            // Includes ForegroundServiceStartNotAllowedException / SecurityException.
            if (intent == null) {
                // Android killed and restarted us in the background, where a location service
                // may not start. Keep the user's setting so the app resumes the watch when it
                // is next opened, and say so instead of going quiet.
                postInterrupted()
            } else {
                setEnabled(this, false)
            }
            stopWatch()
            return START_NOT_STICKY
        }

        running.set(true)
        (getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager)
            ?.cancel(INTERRUPTED_NOTIFICATION_ID)
        handler.removeCallbacks(tick)
        handler.post(tick)
        return START_STICKY
    }

    override fun onDestroy() {
        running.set(false)
        if (::handler.isInitialized) {
            handler.removeCallbacksAndMessages(null)
        }
        if (::thread.isInitialized) {
            thread.quitSafely()
        }
        executor.shutdownNow()
        super.onDestroy()
    }

    private fun stopWatch() {
        running.set(false)
        if (::handler.isInitialized) {
            handler.removeCallbacks(tick)
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Exception) {
            // ignore
        }
        stopSelf()
    }

    private fun startInForeground(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                STATUS_NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION,
            )
        } else {
            startForeground(STATUS_NOTIFICATION_ID, notification)
        }
    }

    // ---------------------------------------------------------------- polling

    private fun poll() {
        if (!pollInFlight.compareAndSet(false, true)) {
            return
        }
        val telephony = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
        if (telephony == null || !hasLocationPermission(this)) {
            pollInFlight.set(false)
            return
        }

        val settled = AtomicBoolean(false)
        fun finish(list: List<CellInfo>) {
            if (!settled.compareAndSet(false, true)) return
            try {
                evaluate(list)
            } catch (_: Exception) {
                // Never let one bad reading kill the watch.
            } finally {
                pollInFlight.set(false)
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val timeout = Runnable { finish(safeAllCellInfo(telephony)) }
            try {
                handler.postDelayed(timeout, CELL_UPDATE_TIMEOUT_MS)
                telephony.requestCellInfoUpdate(
                    executor,
                    object : TelephonyManager.CellInfoCallback() {
                        override fun onCellInfo(cellInfo: MutableList<CellInfo>) {
                            handler.removeCallbacks(timeout)
                            finish(if (cellInfo.isNotEmpty()) cellInfo else safeAllCellInfo(telephony))
                        }

                        override fun onError(errorCode: Int, detail: Throwable?) {
                            handler.removeCallbacks(timeout)
                            finish(safeAllCellInfo(telephony))
                        }
                    },
                )
                return
            } catch (_: Exception) {
                handler.removeCallbacks(timeout)
            }
        }
        finish(safeAllCellInfo(telephony))
    }

    private fun safeAllCellInfo(telephony: TelephonyManager): List<CellInfo> =
        try {
            telephony.allCellInfo ?: emptyList()
        } catch (_: SecurityException) {
            emptyList()
        } catch (_: Exception) {
            emptyList()
        }

    // ------------------------------------------------------------- evaluation

    private data class Serving(
        val radio: String,
        val mcc: Int?,
        val mnc: Int?,
        val area: Int?,
        val cid: Long?,
    ) {
        val operator: String?
            get() = if (mcc != null && mnc != null) "$mcc|$mnc" else null
    }

    private fun evaluate(cells: List<CellInfo>) {
        // A cell-info callback can arrive after the user stopped the watch; don't
        // evaluate, persist, or notify once the service is no longer running.
        if (!running.get()) {
            return
        }
        val serving = cells.firstOrNull { it.isRegistered }?.let { parseServing(it) } ?: return
        val now = System.currentTimeMillis()
        recordCheck(this, now)
        val baseline = readBaseline()
        val seen = readSeen()
        val prev = previous
        val events = mutableListOf<JSONObject>()

        // 1. 2G/3G downgrade after 4G/5G.
        if (
            prev != null &&
            isLegacy(serving.radio) &&
            (isModern(prev.radio) || (sawModernRadio && !isLegacy(prev.radio))) &&
            prev.radio != serving.radio
        ) {
            val target = radioLabel(serving.radio)
            val areaText = serving.area?.let { ", LAC/TAC $it" } ?: ""
            val servingCidText = serving.cid?.toString() ?: "unknown"
            events.add(
                event(
                    "downgrade",
                    if (serving.radio == "GSM") "critical" else "warning",
                    "Background watch: downgrade to $target",
                    "Serving radio changed from ${radioLabel(prev.radio)} to $target while Background Watch was running. " +
                        "Cell $servingCidText$areaText.",
                    now,
                    "downgrade|${serving.radio}|${serving.cid}",
                ),
            )
        }

        val knownTowers = baseline.towers
        val sameOperatorKnown = knownTowers.filter {
            serving.cid != null && it.cid == serving.cid &&
                (serving.operator == null || it.operator == null || it.unknownOperator || it.operator == serving.operator)
        }

        // 2. Unfamiliar tower: CID never recorded in the saved baseline.
        //    Only after the baseline is mature (>= BASELINE_MATURE_READINGS readings AND
        //    >= BASELINE_MATURE_TOWERS distinct towers), matching towerBaseline.ts. Phones
        //    normally hop between several nearby sectors right after install, so a
        //    1-tower / 4-reading baseline must not raise "unfamiliar tower" warnings.
        //    2G/3G downgrade alerts above are never gated by baseline maturity.
        val baselineMature = baseline.totalReadings >= BASELINE_MATURE_READINGS &&
            knownTowers.map { it.cid }.toSet().size >= BASELINE_MATURE_TOWERS
        val seenKey = "${serving.operator ?: "?"}|${serving.cid}"
        val alreadySeen = seen.has(seenKey)
        if (baselineMature && serving.cid != null && sameOperatorKnown.isEmpty() && !alreadySeen) {
            val knownSite = isKnownSite(serving, knownTowers, seen)
            val opText = serving.operator?.let { ", operator ${it.replace('|', '-')}" } ?: ""
            events.add(
                event(
                    "new_tower",
                    if (knownSite) "info" else "warning",
                    if (knownSite) "Background watch: new sector on a known site" else "Background watch: unfamiliar tower",
                    "Serving cell ID ${serving.cid} (${radioLabel(serving.radio)}$opText) is not among the " +
                        "${knownTowers.size} cell record(s) in your saved local baseline." +
                        if (knownSite) " Its site and LAC/TAC are already known, which is usually normal." else "",
                    now,
                    "new_tower|${serving.operator}|${serving.cid}",
                    serving,
                ),
            )
        }

        // Remember every serving cell so each new one alerts once instead of every cooldown.
        if (serving.cid != null) {
            recordSeen(seen, seenKey, serving.area, now)
        }

        // 3. LAC/TAC mismatch.
        val area = serving.area
        if (area != null) {
            val knownAreasForCid = sameOperatorKnown.mapNotNull { it.area }.toSet()
            val operatorAreas = serving.operator?.let { baseline.operatorAreas[it] } ?: emptySet()
            val cidMismatch = knownAreasForCid.isNotEmpty() && area !in knownAreasForCid
            val sameCellAreaJump = prev != null &&
                prev.cid != null && prev.cid == serving.cid &&
                prev.operator == serving.operator &&
                prev.area != null && prev.area != area &&
                operatorAreas.isNotEmpty() && area !in operatorAreas
            if (cidMismatch || sameCellAreaJump) {
                val expected = if (cidMismatch) knownAreasForCid else operatorAreas
                val mismatchCidText = serving.cid?.toString() ?: "unknown"
                val mismatchScope = if (cidMismatch) "cell" else "operator"
                val expectedText = expected.sorted().joinToString(", ")
                events.add(
                    event(
                        "lac_mismatch",
                        "warning",
                        "Background watch: unexpected LAC/TAC",
                        "Serving cell $mismatchCidText reported LAC/TAC $area, " +
                            "but your saved baseline recorded $expectedText " +
                            "for this $mismatchScope.",
                        now,
                        "lac_mismatch|${serving.operator}|${serving.cid}|$area",
                    ),
                )
            }
        }

        if (isModern(serving.radio)) {
            sawModernRadio = true
        }
        previous = serving

        val fresh = events.filter { passCooldown(it.getString("cooldownKey"), now) }
        if (fresh.isNotEmpty()) {
            persistEvents(fresh)
            // Info events go to the log only; no buzz for a new sector on a known site.
            fresh.filter { it.optString("severity") != "info" }.forEach { postAlert(it) }
        }

        val label = buildString {
            append(radioLabel(serving.radio))
            serving.cid?.let { append(" · CID ").append(it) }
            serving.area?.let { append(" · LAC/TAC ").append(it) }
        }
        if (label != lastServingLabel) {
            lastServingLabel = label
            try {
                val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                nm.notify(STATUS_NOTIFICATION_ID, buildStatusNotification(label))
            } catch (_: Exception) {
                // ignore
            }
        }
    }

    private fun parseServing(info: CellInfo): Serving? {
        fun valid(v: Int?): Int? = if (v != null && v != CellInfo.UNAVAILABLE && v != Int.MAX_VALUE) v else null
        return when (info) {
            is CellInfoLte -> {
                val id = info.cellIdentity
                Serving("LTE", valid(id.mccString?.toIntOrNull()), valid(id.mncString?.toIntOrNull()), valid(id.tac), valid(id.ci)?.toLong())
            }
            is CellInfoWcdma -> {
                val id = info.cellIdentity
                Serving("WCDMA", valid(id.mccString?.toIntOrNull()), valid(id.mncString?.toIntOrNull()), valid(id.lac), valid(id.cid)?.toLong())
            }
            is CellInfoGsm -> {
                val id = info.cellIdentity
                Serving("GSM", valid(id.mccString?.toIntOrNull()), valid(id.mncString?.toIntOrNull()), valid(id.lac), valid(id.cid)?.toLong())
            }
            is CellInfoCdma -> {
                val id = info.cellIdentity
                Serving("CDMA", null, valid(id.systemId), valid(id.networkId), valid(id.basestationId)?.toLong())
            }
            else -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && info is CellInfoNr) {
                    val id = info.cellIdentity as? android.telephony.CellIdentityNr ?: return null
                    val nci = if (id.nci != CellInfo.UNAVAILABLE_LONG && id.nci != Long.MAX_VALUE) id.nci else null
                    Serving("NR", valid(id.mccString?.toIntOrNull()), valid(id.mncString?.toIntOrNull()), valid(id.tac), nci)
                } else {
                    null
                }
            }
        }
    }

    private fun isModern(radio: String) = radio == "LTE" || radio == "NR"
    private fun isLegacy(radio: String) = radio == "GSM" || radio == "WCDMA" || radio == "CDMA"

    private fun radioLabel(radio: String): String = when (radio) {
        "GSM" -> "2G/GSM"
        "WCDMA" -> "3G/WCDMA"
        "CDMA" -> "3G/CDMA"
        "LTE" -> "LTE"
        "NR" -> "5G/NR"
        else -> radio
    }

    // --------------------------------------------------------------- baseline

    private data class KnownTower(
        val operator: String?,
        val cid: Long,
        val area: Int?,
        /** True when the tower was trusted from an event with no known operator (stored mcc -1). */
        val unknownOperator: Boolean = false,
    )
    private data class Baseline(
        val towers: List<KnownTower>,
        val operatorAreas: Map<String, Set<Int>>,
        val totalReadings: Int,
    )

    private fun readBaseline(): Baseline {
        val raw = prefs(this).getString(KEY_BASELINE, null) ?: return Baseline(emptyList(), emptyMap(), 0)
        return try {
            val root = JSONObject(raw)
            val towers = mutableListOf<KnownTower>()
            val towersObj = root.optJSONObject("towers")
            if (towersObj != null) {
                val keys = towersObj.keys()
                while (keys.hasNext()) {
                    val t = towersObj.optJSONObject(keys.next()) ?: continue
                    if (!t.has("cid") || t.isNull("cid")) continue
                    val cid = t.optLong("cid", Long.MIN_VALUE)
                    if (cid == Long.MIN_VALUE) continue
                    val mcc = if (t.has("mcc") && !t.isNull("mcc")) t.optInt("mcc") else null
                    val mnc = if (t.has("mnc") && !t.isNull("mnc")) t.optInt("mnc") else null
                    val area = if (t.has("lac") && !t.isNull("lac")) t.optInt("lac") else null
                    towers.add(
                        KnownTower(
                            if (mcc != null && mnc != null) "$mcc|$mnc" else null,
                            cid,
                            area,
                            mcc != null && mcc < 0,
                        ),
                    )
                }
            }
            val operatorAreas = mutableMapOf<String, MutableSet<Int>>()
            val groups = root.optJSONObject("groups")
            if (groups != null) {
                val keys = groups.keys()
                while (keys.hasNext()) {
                    val g = groups.optJSONObject(keys.next()) ?: continue
                    if (!g.has("mcc") || !g.has("mnc")) continue
                    val op = "${g.optInt("mcc")}|${g.optInt("mnc")}"
                    val lacs = g.optJSONObject("lacs") ?: continue
                    val lk = lacs.keys()
                    while (lk.hasNext()) {
                        lk.next().toIntOrNull()?.let { operatorAreas.getOrPut(op) { mutableSetOf() }.add(it) }
                    }
                }
            }
            Baseline(towers, operatorAreas, root.optInt("totalReadings", 0))
        } catch (_: Exception) {
            Baseline(emptyList(), emptyMap(), 0)
        }
    }

    // ------------------------------------------------------------- seen cells

    /**
     * Cells this service has served from, keyed "mcc|mnc|cid". Kept apart from the JS
     * baseline because JS rewrites that entry from memory and would drop our additions.
     * towerBaseline.ts reads it so the foreground scan does not re-report these cells.
     */
    private fun readSeen(): JSONObject =
        try {
            JSONObject(prefs(this).getString(KEY_BACKGROUND_SEEN, "{}") ?: "{}")
        } catch (_: Exception) {
            JSONObject()
        }

    private fun recordSeen(seen: JSONObject, key: String, area: Int?, now: Long) {
        val existing = seen.optJSONObject(key)
        if (existing != null && now - existing.optLong("last", 0L) < SEEN_REFRESH_MS) {
            return
        }
        val entry = existing ?: JSONObject().put("first", now)
        entry.put("last", now)
        // Keep the first recorded area so a later mismatch cannot overwrite it.
        if (area != null && !entry.has("area")) entry.put("area", area)
        seen.put(key, entry)
        while (seen.length() > MAX_SEEN) {
            var oldestKey: String? = null
            var oldest = Long.MAX_VALUE
            val keys = seen.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                val last = seen.optJSONObject(k)?.optLong("last", 0L) ?: 0L
                if (last < oldest) {
                    oldest = last
                    oldestKey = k
                }
            }
            seen.remove(oldestKey ?: break)
        }
        prefs(this).edit().putString(KEY_BACKGROUND_SEEN, seen.toString()).apply()
    }

    /** An LTE cell ID is site * 256 + sector. Same site and same TAC as a known cell = known site. */
    private fun isKnownSite(serving: Serving, towers: List<KnownTower>, seen: JSONObject): Boolean {
        val cid = serving.cid ?: return false
        val area = serving.area ?: return false
        if (serving.radio != "LTE") return false
        val site = cid / 256
        if (towers.any {
                it.cid / 256 == site && it.area == area &&
                    (it.unknownOperator || it.operator == serving.operator)
            }
        ) {
            return true
        }
        val prefix = "${serving.operator ?: return false}|"
        val keys = seen.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            if (!k.startsWith(prefix)) continue
            val seenCid = k.removePrefix(prefix).toLongOrNull() ?: continue
            if (seenCid / 256 == site && seen.optJSONObject(k)?.optInt("area", -1) == area) return true
        }
        return false
    }

    // ----------------------------------------------------------- persistence

    private fun event(
        kind: String,
        severity: String,
        title: String,
        detail: String,
        timestamp: Long,
        cooldownKey: String,
        cell: Serving? = null,
    ): JSONObject {
        val obj = JSONObject()
        .put("id", "$timestamp-$kind-bg-${(Math.random() * 1_000_000).toInt()}")
        .put("timestamp", timestamp)
        .put("kind", kind)
        .put("severity", severity)
        .put("title", title)
        .put("detail", detail)
        .put("source", "background")
        .put("cooldownKey", cooldownKey)
        if (cell != null) {
            val c = JSONObject()
            cell.cid?.let { c.put("cid", it) }
            cell.mcc?.let { c.put("mcc", it) }
            cell.mnc?.let { c.put("mnc", it) }
            cell.area?.let {
                c.put("area", it)
                if (cell.radio == "LTE" || cell.radio == "NR") c.put("tac", it) else c.put("lac", it)
            }
            c.put("radio", cell.radio)
            obj.put("cell", c)
        }
        return obj
    }

    private fun persistEvents(events: List<JSONObject>) {
        synchronized(BACKGROUND_EVENTS_LOCK) {
        val p = prefs(this)
        val existing = try {
            JSONArray(p.getString(KEY_BACKGROUND_EVENTS, "[]") ?: "[]")
        } catch (_: Exception) {
            JSONArray()
        }
        val merged = JSONArray()
        // Newest first, capped.
        events.reversed().forEach { merged.put(it) }
        for (i in 0 until existing.length()) {
            if (merged.length() >= MAX_EVENTS) break
            merged.put(existing.get(i))
        }
        p.edit().putString(KEY_BACKGROUND_EVENTS, merged.toString()).commit()
        }
    }

    @Synchronized
    private fun passCooldown(key: String, now: Long): Boolean {
        val p = prefs(this)
        val map = try {
            JSONObject(p.getString(KEY_COOLDOWNS, "{}") ?: "{}")
        } catch (_: Exception) {
            JSONObject()
        }
        val last = map.optLong(key, 0L)
        if (last != 0L && now - last < ALERT_COOLDOWN_MS) {
            return false
        }
        val cleaned = JSONObject()
        val keys = map.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            val t = map.optLong(k, 0L)
            if (now - t < ALERT_COOLDOWN_MS) cleaned.put(k, t)
        }
        cleaned.put(key, now)
        p.edit().putString(KEY_COOLDOWNS, cleaned.toString()).apply()
        return true
    }

    // ---------------------------------------------------------- notifications

    private fun contentIntent(): PendingIntent {
        val launch = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            this,
            0,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun buildStatusNotification(servingLabel: String?): Notification {
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, SignalWatchService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val text = if (servingLabel != null) {
            "Monitoring serving cell · $servingLabel"
        } else {
            "Monitoring serving cell"
        }
        return NotificationCompat.Builder(this, CHANNEL_STATUS)
            .setSmallIcon(R.drawable.ic_stat_signaltrace)
            .setContentTitle("SignalTrace Watch active · Monitoring serving cell")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(contentIntent())
            .addAction(0, "Stop watch", stopIntent)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    private fun postInterrupted() {
        try {
            val notification = NotificationCompat.Builder(this, CHANNEL_ALERTS)
                .setSmallIcon(R.drawable.ic_stat_signaltrace)
                .setContentTitle("Background Watch was interrupted")
                .setContentText("Android stopped it. Tap to open SignalTrace and resume.")
                .setAutoCancel(true)
                .setContentIntent(contentIntent())
                .build()
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(INTERRUPTED_NOTIFICATION_ID, notification)
        } catch (_: Exception) {
            // Notification permission may be denied.
        }
    }

    private fun postAlert(event: JSONObject) {
        try {
            val critical = event.optString("severity") == "critical"
            val notification = NotificationCompat.Builder(this, CHANNEL_ALERTS)
                .setSmallIcon(R.drawable.ic_stat_signaltrace)
                .setContentTitle(event.optString("title"))
                .setContentText(event.optString("detail"))
                .setStyle(NotificationCompat.BigTextStyle().bigText(event.optString("detail")))
                .setPriority(if (critical) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setAutoCancel(true)
                .setContentIntent(contentIntent())
                .build()
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(ALERT_NOTIFICATION_BASE + (alertCounter++ % 50), notification)
        } catch (_: Exception) {
            // Notification permission may be denied; the event is still persisted.
        }
    }

    companion object {
        const val ACTION_START = "com.signaltrace.watch.START"
        const val ACTION_STOP = "com.signaltrace.watch.STOP"

        const val CHANNEL_STATUS = "signaltrace_watch_status"
        const val CHANNEL_ALERTS = "signaltrace_watch_alerts"

        const val PREFS_NAME = "signaltrace_prefs"
        const val KEY_BASELINE = "signaltrace.towerBaseline.v1"
        const val KEY_BACKGROUND_EVENTS = "signaltrace.backgroundEvents.v1"
        private const val KEY_BACKGROUND_SEEN = "signaltrace.backgroundSeen.v1"
        private const val KEY_LAST_CHECK = "signaltrace.backgroundWatch.lastCheck"
        private const val KEY_COOLDOWNS = "signaltrace.backgroundWatch.cooldowns"
        private const val KEY_ENABLED = "signaltrace.backgroundWatch.enabled"

        /**
         * Guards signaltrace.backgroundEvents.v1 so the service appending events and the
         * JS bridge consuming (read + clear) them cannot interleave and lose events.
         */
        val BACKGROUND_EVENTS_LOCK = Any()

        /** Keep in sync with BASELINE_MATURE_READINGS / BASELINE_MATURE_TOWERS in towerBaseline.ts. */
        const val BASELINE_MATURE_READINGS = 10
        const val BASELINE_MATURE_TOWERS = 2

        private const val POLL_INTERVAL_MS = 15_000L
        private const val CELL_UPDATE_TIMEOUT_MS = 4_000L
        private const val ALERT_COOLDOWN_MS = 8 * 60_000L
        private const val SEEN_REFRESH_MS = 60 * 60_000L
        private const val MAX_SEEN = 2_000
        private const val CHECK_PERSIST_MS = 60_000L
        private const val MAX_EVENTS = 200
        private const val STATUS_NOTIFICATION_ID = 4101
        private const val INTERRUPTED_NOTIFICATION_ID = 4102
        private const val ALERT_NOTIFICATION_BASE = 4200

        private val running = AtomicBoolean(false)
        private var alertCounter = 0

        fun prefs(context: Context): SharedPreferences =
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

        /** Last evaluated reading. Saved at most once a minute so polling does not wear storage. */
        fun recordCheck(context: Context, now: Long) {
            if (now - lastCheck(context) >= CHECK_PERSIST_MS) {
                prefs(context).edit().putLong(KEY_LAST_CHECK, now).apply()
            }
        }

        fun lastCheck(context: Context): Long = prefs(context).getLong(KEY_LAST_CHECK, 0L)

        fun isRunning(): Boolean = running.get()

        fun isEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_ENABLED, false)

        fun setEnabled(context: Context, enabled: Boolean) {
            prefs(context).edit().putBoolean(KEY_ENABLED, enabled).apply()
        }

        fun hasLocationPermission(context: Context): Boolean =
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED

        fun createChannels(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val status = NotificationChannel(
                CHANNEL_STATUS,
                "Background Watch status",
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "Ongoing notice while SignalTrace Background Watch is monitoring the serving cell."
                setShowBadge(false)
            }
            val alerts = NotificationChannel(
                CHANNEL_ALERTS,
                "StingRay / anomaly alerts",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "Real-time alerts for 2G/3G downgrades, unfamiliar towers, and LAC/TAC mismatches."
                enableVibration(true)
            }
            nm.createNotificationChannel(status)
            nm.createNotificationChannel(alerts)
        }
    }
}
