const radians = Math.PI / 180;
export const wrap = (angle, period = 360) => ((angle % period) + period) % period;

export function operatingPoint(data, turns, current) {
  const ratio = turns / data.turns;
  const fraction = (turns - data.turns) / (data.jointTurns - data.turns);
  const resistance = turns <= data.turns ? data.resistance * ratio
    : data.resistance + fraction * (data.jointResistance - data.resistance);
  const kv = data.kv / ratio;
  const kt = data.kt * ratio;
  return {
    kv, kt, resistance,
    speed: current ? kv * Math.max(0, data.voltage - Math.sqrt(3) * current * resistance) : null,
    torque: kt * current,
    heat: 1.5 * current ** 2 * resistance,
  };
}

export function pairField(axes, pair) {
  const a = axes[pair[0]] * radians;
  const b = axes[pair[1]] * radians;
  return wrap(Math.atan2(Math.sin(a) - Math.sin(b), Math.cos(a) - Math.cos(b)) / radians);
}

export function phaseCurrents(data, field) {
  const phases = {};
  for (const [phase, axis] of Object.entries(data.axes)) {
    phases[phase] = Math.cos((field - axis) * radians);
  }
  return phases;
}

export function position(data, angle, field, torque) {
  const count = torque ? data.pairs : data.detents;
  const target = torque ? field : 0;
  const delta = wrap(target - angle * count + 180) - 180;
  if (180 - Math.abs(delta) < 1e-8) return { travel: 0, force: 0, unstable: true };
  const moment = (torque || data.cogging) * Math.sin(delta * radians);
  return { travel: delta / count, force: moment / data.radiusM, unstable: false };
}
