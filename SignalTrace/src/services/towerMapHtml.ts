import { LEAFLET_CSS, LEAFLET_JS } from '@/vendor/leaflet';
import { mapTheme } from '@/theme/mapTheme';

/**
 * Self-contained Leaflet document for the tower map WebView.
 *
 * - Leaflet is inlined (no CDN), so the map engine always loads offline.
 * - Default basemap: Esri World Dark Gray Canvas raster tiles (free, no API key),
 *   with OpenStreetMap (dark-filtered) as fallback, then a dark grid canvas.
 * - With a user-saved Mapbox public pk. token: Mapbox Dark v11 / Satellite
 *   Streets v12 raster tiles.
 *
 * The document never contains tower data; data is pushed from React Native via
 * window.__stSetData after the page posts {type:'ready'}.
 */

export type MapStyleId = 'dark' | 'satellite';

export interface MapHtmlOptions {
  /** Validated Mapbox public token (pk.) or null for the free dark map. */
  mapboxToken: string | null;
  style: MapStyleId;
}

export const MAPBOX_TOKEN_PATTERN = /^pk\.[A-Za-z0-9._-]{10,}$/;

export function isPublicMapboxToken(token: string | null | undefined): boolean {
  return typeof token === 'string' && MAPBOX_TOKEN_PATTERN.test(token.trim());
}

function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

export function buildTowerMapHtml(options: MapHtmlOptions): string {
  const token = isPublicMapboxToken(options.mapboxToken) ? (options.mapboxToken as string).trim() : null;
  const config = {
    theme: mapTheme,
    mapboxToken: token,
    style: token && options.style === 'satellite' ? 'satellite' : 'dark',
  };

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src https:;" />
<style>${LEAFLET_CSS}</style>
<style>
  html, body { margin: 0; padding: 0; height: 100%; width: 100%; overflow: hidden; background: ${mapTheme.canvas}; }
  #map { position: absolute; inset: 0; background: ${mapTheme.canvas}; }
  #grid { position: absolute; inset: 0; pointer-events: none; display: none; }
  .leaflet-container { background: ${mapTheme.canvas}; font-family: -apple-system, Roboto, sans-serif; }
  .leaflet-control-attribution { background: ${mapTheme.attributionBg} !important; color: ${mapTheme.attributionText} !important; font-size: 9px; }
  .leaflet-control-attribution a { color: ${mapTheme.attributionText} !important; }
  .leaflet-control-zoom { display: none; }
  /* ---- Night Neon markers (Dez spec) ---- */
  .st-mk { position: relative; }
  .st-mk .halo { position: absolute; border-radius: 50%; box-sizing: border-box; }
  .st-mk .core { position: absolute; border-radius: 50%; box-sizing: border-box; display: flex; align-items: center; justify-content: center; }
  .st-mk .dot { border-radius: 50%; }
  .st-mk .dia { width: 7px; height: 7px; transform: rotate(45deg); border-radius: 1px; }
  .st-mk.selected .core { outline: 2px solid ${mapTheme.selection}; outline-offset: 2px; }
  .st-user { position: relative; width: 28px; height: 28px; }
  .st-user .halo { position: absolute; left: 0; top: 0; width: 28px; height: 28px; border-radius: 50%; box-sizing: border-box; background: ${mapTheme.userAccuracyFill}; border: 1px solid ${mapTheme.userAccuracyLine}; }
  .st-user .dot { position: absolute; left: 6px; top: 6px; width: 12px; height: 12px; border-radius: 50%; background: ${mapTheme.userDot}; border: 2px solid ${mapTheme.userDotRing}; box-sizing: content-box; }
  .st-chip-wrap { background: transparent; border: 0; }
  .st-chip { display: inline-block; transform: translate(-50%, -50%); padding: 2px 7px; border-radius: 999px; white-space: nowrap; background: ${mapTheme.chipBg}; border: 1px solid ${mapTheme.chipBorder}; font: 600 11px -apple-system, Roboto, sans-serif; font-variant-numeric: tabular-nums; }
  #badge { position: absolute; left: 12px; bottom: 8px; z-index: 600; display: none; padding: 4px 8px; border-radius: 8px; font: 600 10px -apple-system, Roboto, sans-serif; color: ${mapTheme.overlayMuted}; background: ${mapTheme.overlayBg}; border: 1px solid ${mapTheme.overlayBorder}; }
</style>
</head>
<body>
<div id="map"></div>
<canvas id="grid"></canvas>
<div id="badge">Offline · dark grid (tiles unavailable)</div>
<script>${LEAFLET_JS}</script>
<script>
(function () {
  var CFG = ${safeJson(config)};
  var T = CFG.theme;
  function post(msg) {
    try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(msg)); } catch (e) {}
  }

  var map = L.map('map', { zoomControl: false, attributionControl: true, preferCanvas: false, worldCopyJump: true });
  map.setView([20, 0], 2);

  var grid = document.getElementById('grid');
  var badge = document.getElementById('badge');
  function drawGrid() {
    var w = grid.clientWidth || window.innerWidth, h = grid.clientHeight || window.innerHeight;
    var dpr = window.devicePixelRatio || 1;
    grid.width = w * dpr; grid.height = h * dpr;
    var ctx = grid.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = T.canvas; ctx.fillRect(0, 0, w, h);
    var step = 32;
    for (var x = 0; x <= w; x += step) {
      ctx.strokeStyle = (x / step) % 4 === 0 ? T.gridLineMajor : T.gridLine;
      ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); ctx.stroke();
    }
    for (var y = 0; y <= h; y += step) {
      ctx.strokeStyle = (y / step) % 4 === 0 ? T.gridLineMajor : T.gridLine;
      ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); ctx.stroke();
    }
  }
  function showGrid(on) {
    grid.style.display = on ? 'block' : 'none';
    badge.style.display = on ? 'block' : 'none';
    if (on) drawGrid();
  }
  window.addEventListener('resize', function () { if (grid.style.display === 'block') drawGrid(); map.invalidateSize(); });

  // ---- Basemap with fallback chain ----
  var tileLayer = null;
  var loadedAny = false;
  var errors = 0;
  var chain = [];
  var chainIndex = 0;

  function sources() {
    var list = [];
    if (CFG.mapboxToken) {
      var styleId = CFG.style === 'satellite' ? 'satellite-streets-v12' : 'dark-v11';
      list.push({
        url: 'https://api.mapbox.com/styles/v1/mapbox/' + styleId + '/tiles/256/{z}/{x}/{y}@2x?access_token=' + encodeURIComponent(CFG.mapboxToken),
        attribution: '&copy; <a href="https://www.mapbox.com/about/maps/">Mapbox</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 20, filter: ''
      });
    }
    // Esri World Dark Gray Canvas (keyless). CARTO raster tiles now require an API key
    // and otherwise render an "API KEY REQUIRED" watermark, so they are not used.
    list.push({
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 16, filter: T.darkTileFilter
    });
    list.push({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19, filter: T.osmFallbackFilter
    });
    return list;
  }

  function useSource(i) {
    if (tileLayer) { map.removeLayer(tileLayer); tileLayer = null; }
    chainIndex = i;
    loadedAny = false; errors = 0;
    if (i >= chain.length) { showGrid(true); post({ type: 'basemap', source: 'grid' }); return; }
    showGrid(false);
    var src = chain[i];
    tileLayer = L.tileLayer(src.url, { attribution: src.attribution, maxZoom: src.maxZoom, subdomains: src.subdomains || 'abc', crossOrigin: false });
    tileLayer.on('tileload', function () { loadedAny = true; });
    tileLayer.on('tileerror', function () {
      errors += 1;
      if (!loadedAny && errors >= 3) { useSource(chainIndex + 1); }
    });
    tileLayer.addTo(map);
    var pane = map.getPane('tilePane');
    if (pane) pane.style.filter = src.filter || '';
    setTimeout(function () { if (!loadedAny && chainIndex === i) { useSource(i + 1); } }, 9000);
  }
  chain = sources();
  useSource(0);

  // ---- Overlays ----
  var overlay = L.layerGroup().addTo(map);
  var state = { features: [], user: null, selectedId: null, showRings: true };
  var didInitialFit = false;

  // Beam / ring tint follows the serving tower's status.
  function servingTint(f) {
    if (f.status === 'ghost') return T.ghost;
    if (f.status === 'unfamiliar') return T.unfamiliar;
    return T.serving;
  }

  function markerSpec(f) {
    if (f.serving) return { size: 24, halo: 40, ring: T.serving, ringW: 2.5, fill: T.servingFill, haloFill: T.servingHalo, dot: 8, dotColor: T.serving };
    switch (f.status) {
      case 'trusted': return { size: 18, halo: 26, ring: T.trustedRing, ringW: 1.5, fill: T.trustedFill, haloFill: T.trustedHalo, dot: 5, dotColor: T.trusted };
      case 'unfamiliar': return { size: 20, halo: 32, ring: T.unfamiliar, ringW: 2, fill: T.unfamiliarFill, haloFill: T.unfamiliarHalo, dot: 6, dotColor: T.unfamiliar };
      case 'ghost': return { size: 22, halo: 36, ring: T.ghost, ringW: 2, fill: T.ghostFill, haloFill: T.ghostHalo, haloRing: T.ghostHaloRing, diamond: true };
      default: return { size: 18, halo: 26, ring: T.observed, ringW: 1.5, fill: T.observedFill, haloFill: T.observedHalo, dot: 5, dotColor: T.observed };
    }
  }

  function markerHtml(f) {
    var m = markerSpec(f);
    var off = (m.halo - m.size) / 2;
    var cls = 'st-mk ' + f.status + (f.serving ? ' serving' : '') + (state.selectedId === f.id ? ' selected' : '');
    var haloStyle = 'left:0;top:0;width:' + m.halo + 'px;height:' + m.halo + 'px;background:' + m.haloFill + ';'
      + (m.haloRing ? 'border:1.5px dashed ' + m.haloRing + ';' : '');
    var coreStyle = 'left:' + off + 'px;top:' + off + 'px;width:' + m.size + 'px;height:' + m.size + 'px;background:' + m.fill + ';border:' + m.ringW + 'px solid ' + m.ring + ';';
    var inner = m.diamond
      ? '<div class="dia" style="background:' + T.ghost + '"></div>'
      : '<div class="dot" style="width:' + m.dot + 'px;height:' + m.dot + 'px;background:' + m.dotColor + '"></div>';
    return { halo: m.halo, html: '<div class="' + cls + '" style="width:' + m.halo + 'px;height:' + m.halo + 'px"><div class="halo" style="' + haloStyle + '"></div><div class="core" style="' + coreStyle + '">' + inner + '</div></div>' };
  }

  function fmtDist(m) {
    if (m == null || !isFinite(m)) return null;
    if (m < 1000) return Math.round(m) + ' m';
    return (m / 1000).toFixed(m < 10000 ? 2 : 1) + ' km';
  }

  function render() {
    overlay.clearLayers();
    var u = state.user;
    if (u && u.accuracyMeters && isFinite(u.accuracyMeters) && u.accuracyMeters > 0) {
      L.circle([u.latitude, u.longitude], { radius: u.accuracyMeters, color: T.userAccuracyLine, weight: 1, fillColor: T.userAccuracyFill, fillOpacity: 1, interactive: false }).addTo(overlay);
    }
    var serving = null;
    state.features.forEach(function (f) { if (f.serving) serving = f; });
    if (serving) {
      var tint = servingTint(serving);
      var warn = tint !== T.serving;
      if (state.showRings) {
        var radius = serving.rangeMeters;
        if (!radius && u) {
          // No dataset range: outer ring reaches the phone's real position (distance actually observed).
          radius = map.distance([u.latitude, u.longitude], [serving.latitude, serving.longitude]);
        }
        if (radius && isFinite(radius) && radius > 0) {
          L.circle([serving.latitude, serving.longitude], {
            radius: radius, weight: 1, dashArray: T.rangeOuterDash,
            color: warn ? (tint === T.ghost ? T.rangeOuterLineBad : T.rangeOuterLineWarn) : T.rangeOuterLine, opacity: 1,
            fillColor: warn ? (tint === T.ghost ? T.rangeOuterFillBad : T.rangeOuterFillWarn) : T.rangeOuterFill, fillOpacity: 1, interactive: false
          }).addTo(overlay);
          L.circle([serving.latitude, serving.longitude], {
            radius: radius * 0.5, weight: 1,
            color: warn ? (tint === T.ghost ? T.rangeInnerLineBad : T.rangeInnerLineWarn) : T.rangeInnerLine, opacity: 1,
            fillColor: warn ? (tint === T.ghost ? T.rangeInnerFillBad : T.rangeInnerFillWarn) : T.rangeInnerFill, fillOpacity: 1, interactive: false
          }).addTo(overlay);
        }
      }
      if (u) {
        var line = [[u.latitude, u.longitude], [serving.latitude, serving.longitude]];
        L.polyline(line, { color: tint, weight: T.beamGlowWidth, opacity: T.beamGlowOpacity, lineCap: 'round', interactive: false }).addTo(overlay);
        L.polyline(line, { color: tint, weight: T.beamCoreWidth, opacity: T.beamCoreOpacity, dashArray: T.beamDash, lineCap: 'round', interactive: false }).addTo(overlay);
        var dist = serving.distanceMeters;
        if (dist == null || !isFinite(dist)) dist = map.distance(line[0], line[1]);
        var label = fmtDist(dist);
        if (label) {
          var mid = [(u.latitude + serving.latitude) / 2, (u.longitude + serving.longitude) / 2];
          var chip = L.divIcon({ html: '<div class="st-chip" style="color:' + tint + '">' + label + '</div>', className: 'st-chip-wrap', iconSize: [0, 0], iconAnchor: [0, 0] });
          L.marker(mid, { icon: chip, interactive: false, keyboard: false, zIndexOffset: 500 }).addTo(overlay);
        }
      }
    }
    state.features.forEach(function (f) {
      var mk = markerHtml(f);
      var icon = L.divIcon({ html: mk.html, className: '', iconSize: [mk.halo, mk.halo], iconAnchor: [mk.halo / 2, mk.halo / 2] });
      var z = f.serving ? 1000 : f.status === 'ghost' ? 300 : f.status === 'unfamiliar' ? 200 : 0;
      var m = L.marker([f.latitude, f.longitude], { icon: icon, keyboard: false, zIndexOffset: z });
      m.on('click', function () { state.selectedId = f.id; render(); post({ type: 'select', id: f.id }); });
      m.addTo(overlay);
    });
    if (u) {
      var uIcon = L.divIcon({ html: '<div class="st-user"><div class="halo"></div><div class="dot"></div></div>', className: '', iconSize: [28, 28], iconAnchor: [14, 14] });
      L.marker([u.latitude, u.longitude], { icon: uIcon, interactive: false, zIndexOffset: 2000 }).addTo(overlay);
    }
  }

  function allPoints() {
    var pts = state.features.map(function (f) { return [f.latitude, f.longitude]; });
    if (state.user) pts.push([state.user.latitude, state.user.longitude]);
    return pts;
  }

  function fitAll() {
    var pts = allPoints();
    if (pts.length === 0) return;
    if (pts.length === 1) { map.setView(pts[0], 14); return; }
    map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 16 });
  }

  window.__stSetData = function (payload) {
    try {
      state.features = Array.isArray(payload.features) ? payload.features : [];
      state.user = payload.user || null;
      if (payload.selectedId !== undefined) state.selectedId = payload.selectedId;
      render();
      if (!didInitialFit && allPoints().length > 0) { didInitialFit = true; fitAll(); }
    } catch (e) { post({ type: 'error', message: String(e) }); }
  };
  window.__stFitAll = fitAll;
  window.__stSetRings = function (on) { state.showRings = !!on; render(); };
  window.__stRecenter = function () {
    if (state.user) { map.setView([state.user.latitude, state.user.longitude], Math.max(map.getZoom(), 14)); }
    else { fitAll(); }
  };
  window.__stFocus = function (id) {
    for (var i = 0; i < state.features.length; i++) {
      var f = state.features[i];
      if (f.id === id) { map.setView([f.latitude, f.longitude], Math.max(map.getZoom(), 14)); return; }
    }
  };

  map.on('click', function () { if (state.selectedId) { state.selectedId = null; render(); post({ type: 'deselect' }); } });

  post({ type: 'ready' });
})();
</script>
</body>
</html>`;
}
