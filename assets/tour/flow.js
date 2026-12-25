
export function polyline(points) {
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay, az] = points[i - 1], [bx, by, bz] = points[i];
    cumulative.push(cumulative[i - 1] + Math.hypot(bx - ax, by - ay, bz - az));
  }
  return {points, cumulative, length: cumulative[cumulative.length - 1]};
}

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

export function travelMinutes(lengthM, view) {
  return lengthM / view.speed_m_per_s * view.minutes_per_second;
}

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
