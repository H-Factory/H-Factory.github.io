// Pure timing and path helpers for the factory tour (no DOM, no three.js).
// Positions are glTF metres. Times are simulated minutes of the chain run.

export function polyline(points) {
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay, az] = points[i - 1], [bx, by, bz] = points[i];
    cumulative.push(cumulative[i - 1] + Math.hypot(bx - ax, by - ay, bz - az));
  }
  return {points, cumulative, length: cumulative[cumulative.length - 1]};
}

// Point and horizontal heading (radians about +Y) at arc length s.
export function pointAt(line, s) {
  const {points, cumulative} = line;
  const d = Math.min(Math.max(s, 0), line.length);
  let i = 1;
  while (i < points.length - 1 && cumulative[i] < d) i++;
  const span = cumulative[i] - cumulative[i - 1] || 1;
  const f = (d - cumulative[i - 1]) / span;
  const a = points[i - 1], b = points[i];
  return {
    position: [0, 1, 2].map(k => a[k] + (b[k] - a[k]) * f),
    heading: Math.atan2(b[0] - a[0], b[2] - a[2]),
  };
}

// Simulated minutes a part needs for one leg at the display speed.
export function travelMinutes(lengthM, view) {
  return lengthM / view.speed_m_per_s * view.minutes_per_second;
}

// Parts leave a cell every takt_min simulated minutes, the chain result divided
// by the shift length. Part j leaves at j * takt - travel / 2, so every leg
// shows a part in transit at t = 0. Returns arc lengths of the visible parts.
export function partsInTransit(leg, t, view) {
  const travel = travelMinutes(leg.length_m, view);
  const first = Math.ceil((t - travel + travel / 2) / leg.takt_min);
  const last = Math.floor((t + travel / 2) / leg.takt_min);
  const result = [];
  for (let j = first; j <= last; j++) {
    const departed = j * leg.takt_min - travel / 2;
    const s = (t - departed) / travel * leg.length_m;
    if (s >= 0 && s <= leg.length_m) result.push({index: j, s});
  }
  return result;
}

// Upper bound of simultaneous parts on one leg, used to size instanced meshes.
export function capacityOf(leg, view) {
  return Math.ceil(travelMinutes(leg.length_m, view) / leg.takt_min) + 1;
}

export function shiftClock(t, shiftMin) {
  const shift = Math.floor(t / shiftMin) + 1;
  const minutes = ((t % shiftMin) + shiftMin) % shiftMin;
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(Math.floor(minutes % 60)).padStart(2, '0');
  return {shift, label: `${hh}:${mm}`};
}
