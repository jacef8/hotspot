/**
 * HOTSPOT - Geolocation Engine & Math Utilities
 * Optimized for Android & iOS mobile browsers.
 * Standard US Customary Units (Feet & Yards).
 */

class HotspotGeo {
  constructor() {
    this.watchId = null;
    this.currentPosition = { lat: 37.774929, lng: -122.419416, timestamp: Date.now() }; // Default fallback
    this.accuracyFeet = 25;
    this.hasRealFix = false;   // true once the phone has reported an actual position
    this.positionHistory = [];
    this.lagBuffers = {};   // keyed per target; see getBufferedPosition
    this.soloHiderPosition = null;
    this.onPositionUpdate = null;
    this.onError = null;
    this.isProtocolWarning = false;
    this.deviceHeading = null;
    this.headingIsAbsolute = false;
    this.headingSamples = [];
    this.headingUpdatedAt = 0;
    this.compassStarted = false;
    this.lastErrorCode = 0;
    this.batterySaver = false;

    this.checkProtocol();
  }

  setBatterySaver(on) {
    this.batterySaver = !!on;
    // Restart an active watch so the new accuracy and cache settings take effect.
    if (this.watchId !== null) this.startTracking(this.onPositionUpdate, this.onError);
  }

  trackingOptions() {
    if (this.batterySaver) {
      return { enableHighAccuracy: false, timeout: 15000, maximumAge: 8000 };
    }
    return { enableHighAccuracy: true, timeout: 10000, maximumAge: 3000 };
  }

  isTracking() {
    return this.watchId !== null;
  }

  checkProtocol() {
    const protocol = window.location.protocol;
    if (protocol === 'file:' || protocol === 'content:') {
      this.isProtocolWarning = true;
    }
  }

  startTracking(onUpdate, onError) {
    this.onPositionUpdate = onUpdate;
    this.onError = onError;

    // Nothing is reported until the phone has a real fix. This used to emit the
    // built-in fallback coordinate straight away, which the app then broadcast
    // as if it were the player's location — a phone with GPS switched off
    // showed up 2,000 miles away and the round started anyway. The fallback
    // now exists only so the solo drill has somewhere to stand.
    if (this.hasRealFix && this.onPositionUpdate) {
      this.onPositionUpdate({
        ...this.currentPosition,
        accuracy: this.accuracyFeet,
        isProtocolWarning: this.isProtocolWarning
      });
    }

    if (!('geolocation' in navigator)) {
      if (this.onError) this.onError('This browser cannot share location.');
      return;
    }

    const options = this.trackingOptions();

    // Explicitly call getCurrentPosition FIRST to force Android permission prompt & instant fix!
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => this.handlePosSuccess(pos),
        (err) => this.handlePosError(err),
        options
      );
    } catch(e) {}

    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
    }

    try {
      this.watchId = navigator.geolocation.watchPosition(
        (pos) => this.handlePosSuccess(pos),
        (err) => this.handlePosError(err),
        options
      );
    } catch(e) {}
  }

  stopTracking() {
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  }

  handlePosSuccess(pos) {
    if (!pos || !pos.coords) return;

    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const accuracyMeters = pos.coords.accuracy || 8;
    const accuracyFeet = Math.round(accuracyMeters * 3.28084);
    const timestamp = pos.timestamp || Date.now();

    this.currentPosition = { lat, lng, timestamp };
    this.accuracyFeet = accuracyFeet;
    this.hasRealFix = true;
    this.lastErrorCode = 0;

    // Bounded: this is only a short recent history, and it used to grow for as
    // long as the app stayed open.
    this.positionHistory.push({ lat, lng, accuracy: accuracyFeet, timestamp });
    if (this.positionHistory.length > 120) this.positionHistory.shift();

    if (this.onPositionUpdate) {
      this.onPositionUpdate({
        lat,
        lng,
        accuracy: accuracyFeet,
        timestamp,
        isProtocolWarning: this.isProtocolWarning
      });
    }
  }

  handlePosError(err) {
    // Each of these is shown in the banner at the top of the screen, which is
    // also the button that retries — so each says what to do and stays short.
    this.lastErrorCode = err && typeof err.code === 'number' ? err.code : 0;
    let msg = 'No location yet. Tap here to try again.';
    if (err && err.code === 1) { // PERMISSION_DENIED
      // The browser will not ask again once Block has been chosen, so say
      // where the switch is on this kind of phone.
      const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      msg = iOS
        ? 'Location is blocked. On iPhone: Settings > Privacy & Security > Location Services > Safari Websites > Allow. Then tap here to reload.'
        : 'Location is blocked. Tap the lock icon in the address bar > Permissions > Location > Allow. Then tap here to reload.';
    } else if (err && err.code === 2) { // POSITION_UNAVAILABLE
      msg = 'No location signal. Turn on Location, then tap here.';
    } else if (err && err.code === 3) { // TIMEOUT
      msg = 'Still looking for GPS. Tap here to try again.';
    }

    if (this.isProtocolWarning) {
      msg = 'Opened as a local file. GPS only works from the https web address.';
    }

    if (this.onError) this.onError(msg);
  }

  // Returns distance in Feet
  calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3; // Earth radius in meters
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δφ = ((lat2 - lat1) * Math.PI) / 180;
    const Δλ = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    const meters = R * c;
    return meters * 3.28084; // Convert meters to Feet
  }

  calculateBearing(lat1, lon1, lat2, lon2) {
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δλ = ((lon2 - lon1) * Math.PI) / 180;

    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    const θ = Math.atan2(y, x);

    return ((θ * 180) / Math.PI + 360) % 360;
  }

  // Returns a { lat, lng } point offset from an arbitrary origin.
  // distanceFeet in FEET, bearingDeg in degrees clockwise from true north.
  offsetPosition(lat, lng, distanceFeet, bearingDeg) {
    const R = 6371e3;
    const d = distanceFeet / 3.28084;
    const brng = (bearingDeg * Math.PI) / 180;
    const lat1 = (lat * Math.PI) / 180;
    const lon1 = (lng * Math.PI) / 180;

    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(d / R) +
      Math.cos(lat1) * Math.sin(d / R) * Math.cos(brng)
    );

    const lon2 = lon1 + Math.atan2(
      Math.sin(brng) * Math.sin(d / R) * Math.cos(lat1),
      Math.cos(d / R) - Math.sin(lat1) * Math.sin(lat2)
    );

    return {
      lat: (lat2 * 180) / Math.PI,
      lng: (lon2 * 180) / Math.PI
    };
  }

  // iOS 13+ requires a user gesture before granting orientation access.
  requestCompassPermission() {
    if (this.compassStarted) return;

    const attach = () => {
      this.compassStarted = true;
      // The averaged samples are stale the moment the screen turns.
      const reset = () => { this.headingSamples = []; };
      window.addEventListener('orientationchange', reset);
      try { if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', reset); } catch (e) {}
      // deviceorientationabsolute is true-north referenced. Plain
      // deviceorientation on Android is often relative to an arbitrary origin,
      // which would swing the arrow confidently in the wrong direction, so a
      // relative reading is never allowed to overwrite an absolute one.
      window.addEventListener('deviceorientationabsolute', (e) => this.handleOrientation(e, true), true);
      window.addEventListener('deviceorientation', (e) => this.handleOrientation(e, false), true);
    };

    try {
      if (typeof DeviceOrientationEvent !== 'undefined' &&
          typeof DeviceOrientationEvent.requestPermission === 'function') {
        DeviceOrientationEvent.requestPermission()
          .then((state) => { if (state === 'granted') attach(); })
          .catch(() => {});
      } else {
        attach();
      }
    } catch(e) {}
  }

  handleOrientation(e, fromAbsoluteEvent) {
    if (!e) return;

    let heading = null;
    let absolute = false;

    if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading)) {
      heading = e.webkitCompassHeading;              // iOS: already true-north clockwise
      absolute = true;
    } else if (typeof e.alpha === 'number' && !isNaN(e.alpha)) {
      // Android: alpha is counter-clockwise and read from the phone's top
      // edge. In a browser tab the page can turn sideways, and then the
      // radar's top is a different edge, so add the screen's turn.
      heading = (360 - e.alpha + this.screenAngle()) % 360;
      absolute = !!(fromAbsoluteEvent || e.absolute);
    }

    if (heading === null) return;

    // Once we have a true-north source, ignore relative ones entirely.
    if (this.headingIsAbsolute && !absolute) return;
    this.headingIsAbsolute = absolute;
    this.pushHeadingSample(heading);
  }

  // Compass output is noisy; average the last few samples so the arrow settles
  // instead of twitching. Averaged on the unit circle so 359° and 1° average to
  // 0° rather than 180°.
  pushHeadingSample(deg) {
    const rad = (deg * Math.PI) / 180;
    this.headingSamples.push({ s: Math.sin(rad), c: Math.cos(rad) });
    if (this.headingSamples.length > 6) this.headingSamples.shift();

    let s = 0, c = 0;
    this.headingSamples.forEach(v => { s += v.s; c += v.c; });
    this.deviceHeading = (((Math.atan2(s, c) * 180) / Math.PI) + 360) % 360;
    this.headingUpdatedAt = Date.now();
  }

  // How far the screen content is turned from the phone's upright position
  // (0, 90, 180 or 270). 0 when the browser cannot say.
  screenAngle() {
    try {
      if (screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
      if (typeof window.orientation === 'number') return (window.orientation + 360) % 360;
    } catch (e) {}
    return 0;
  }

  // Only trust a heading that is true-north referenced and still arriving.
  hasUsableHeading() {
    return this.headingIsAbsolute
      && typeof this.deviceHeading === 'number'
      && !!this.headingUpdatedAt
      && (Date.now() - this.headingUpdatedAt) < 3000;
  }

  // Distance rings, in FEET. Widened from the old ladder because the previous
  // close-in rings (BAYING 25-65ft, TREED <25ft) were narrower than ordinary
  // phone GPS error, so two players 90ft apart could read as "on top of you".
  //
  //   COLD     > 250 ft
  //   WARM     100 - 250 ft
  //   HOT       60 - 100 ft
  //   HOTTER    40 -  60 ft
  //   RED HOT  <  40 ft   (auto-tag range)
  //
  // HOT starts at 100ft, not 150 — the hot zone was far too wide to be useful.
  //
  // marginFeet is the combined GPS uncertainty of both phones. A hot reading is
  // only meaningful if the error is smaller than the ring itself, so the band is
  // capped when the fix is poor rather than claiming false confidence.
  getDistanceBand(feet, marginFeet = 0, tagRadiusFeet = 20) {
    // RED HOT is exactly the catch zone, whatever the host set it to, so the
    // hottest reading always means "you are close enough to tag".
    const tag = Math.max(8, tagRadiusFeet || 20);
    const hotter = Math.max(tag + 15, 45);

    const BANDS = [
      // Ironbow thermal ramp: cold iron through to white-hot. The band colour
      // now means the same thing the band name does, instead of five unrelated
      // accent colours.
      { band: 'COLD',   label: 'COLD',    color: '#4C5BA8', pulseMs: 1600, min: 250 },
      { band: 'WARM',   label: 'WARM',    color: '#9B3FA0', pulseMs: 1100, min: 100 },
      { band: 'HOT',    label: 'HOT',     color: '#E0452A', pulseMs: 700,  min: hotter },
      { band: 'HOTTER', label: 'HOTTER',  color: '#FF8A00', pulseMs: 400,  min: tag },
      { band: 'REDHOT', label: 'RED HOT', color: '#FFE9A3', pulseMs: 180,  min: -1 }
    ];

    let idx = BANDS.findIndex(b => feet > b.min);
    if (idx < 0) idx = BANDS.length - 1;

    // Cap how hot we are willing to claim, based on how good the fix is.
    let maxIdx = BANDS.length - 1;
    if (marginFeet > 100) maxIdx = 1;      // no hotter than WARM
    else if (marginFeet > 60) maxIdx = 2;  // no hotter than HOT

    // RED HOT means "close enough to tag". When the fix is too loose for the
    // auto-tag to fire, the hottest honest reading is HOTTER, and the readout
    // says why; it used to show RED HOT while no tag could ever happen.
    const tagBlocked = marginFeet > this.tagMarginAllowed(tagRadiusFeet);
    if (tagBlocked && maxIdx > 3) maxIdx = 3;

    const capped = idx > maxIdx;
    if (capped) idx = maxIdx;

    return { ...BANDS[idx], capped, tagBlocked };
  }

  // Combined uncertainty of two independent GPS fixes.
  combinedAccuracy(accA, accB) {
    const a = (typeof accA === 'number' && accA > 0) ? accA : 25;
    const b = (typeof accB === 'number' && accB > 0) ? accB : 25;
    return Math.round(Math.sqrt(a * a + b * b));
  }

  // An auto-tag is only credible when the combined GPS uncertainty is small
  // relative to the catch radius. A tight 12ft tag on a ±40ft fix would fire on
  // noise rather than on an actual catch, so the gate scales with the radius
  // (with a floor, otherwise a tight setting could never trigger at all).
  tagMarginAllowed(tagRadiusFeet = 20) {
    const tag = Math.max(8, tagRadiusFeet || 20);
    return Math.max(30, Math.round(tag * 1.75));
  }
  isTagCredible(marginFeet, tagRadiusFeet = 20) {
    return marginFeet <= this.tagMarginAllowed(tagRadiusFeet);
  }

  // targetKey separates the real hider, a decoy, and the solo-drill hider. They
  // previously shared ONE buffer, so while a decoy was live the 5-second lookup
  // could return a real-hider coordinate (or vice versa) — the anti-snipe delay
  // was handing back the wrong target's position.
  getBufferedPosition(rawPos, realTimeHiderPos, targetKey = 'hider') {
    if (!rawPos || !realTimeHiderPos) return rawPos;

    const rawDistFeet = this.calculateDistance(
      rawPos.lat, rawPos.lng,
      realTimeHiderPos.lat, realTimeHiderPos.lng
    );

    const now = Date.now();
    if (!this.lagBuffers) this.lagBuffers = {};
    const buf = (this.lagBuffers[targetKey] || [])
      .filter(p => now - p.timestamp <= 10000);
    buf.push({ ...realTimeHiderPos, timestamp: now });
    this.lagBuffers[targetKey] = buf;

    // 5-second lag buffer if outside 165 feet (50 meters)
    if (rawDistFeet > 165) {
      const targetTime = now - 5000;
      return buf.find(p => p.timestamp >= targetTime) || buf[0] || realTimeHiderPos;
    }
    return realTimeHiderPos;
  }

  clearLagBuffers() {
    this.lagBuffers = {};
  }

  vibratePulse(pulseMs) {
    if ('vibrate' in navigator) {
      try {
        const duration = Math.min(100, Math.max(30, Math.floor(pulseMs * 0.25)));
        navigator.vibrate(duration);
      } catch (e) {}
    }
  }

  startSoloDrill(distanceFeet = 300) {
    if (!this.currentPosition) {
      this.currentPosition = { lat: 37.774929, lng: -122.419416, timestamp: Date.now() };
    }
    return this.setSoloHiderDistance(distanceFeet);
  }

  setSoloHiderDistance(distanceFeet) {
    const bearingDeg = 45;
    const bearingRad = (bearingDeg * Math.PI) / 180;
    const distanceMeters = distanceFeet / 3.28084;

    const R = 6371e3;
    const lat1 = (this.currentPosition.lat * Math.PI) / 180;
    const lon1 = (this.currentPosition.lng * Math.PI) / 180;

    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(distanceMeters / R) +
      Math.cos(lat1) * Math.sin(distanceMeters / R) * Math.cos(bearingRad)
    );

    const lon2 = lon1 + Math.atan2(
      Math.sin(bearingRad) * Math.sin(distanceMeters / R) * Math.cos(lat1),
      Math.cos(distanceMeters / R) - Math.sin(lat1) * Math.sin(lat2)
    );

    this.soloHiderPosition = {
      lat: (lat2 * 180) / Math.PI,
      lng: (lon2 * 180) / Math.PI,
      timestamp: Date.now(),
      isVirtual: true,
      currentDistFeet: distanceFeet
    };

    return this.soloHiderPosition;
  }

  moveSoloHiderCloser(deltaFeet = 75) {
    if (!this.soloHiderPosition) this.startSoloDrill(300);
    const currentDist = this.soloHiderPosition.currentDistFeet || 300;
    const newDist = Math.max(10, currentDist - deltaFeet);
    return this.setSoloHiderDistance(newDist);
  }

  moveSoloHiderAway(deltaFeet = 75) {
    if (!this.soloHiderPosition) this.startSoloDrill(300);
    const currentDist = this.soloHiderPosition.currentDistFeet || 300;
    const newDist = Math.min(600, currentDist + deltaFeet);
    return this.setSoloHiderDistance(newDist);
  }
}

window.hotspotGeo = new HotspotGeo();
