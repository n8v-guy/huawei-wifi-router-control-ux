function positiveSeconds(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value))) {
    const n = Number(value);
    if (n > 0) return n;
  }
  return null;
}

/// Huawei AccessRecord looks like "2026-12-25 20:00:39#1#1".
export function accessRecordAt(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  const started = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
  );
  return Number.isNaN(started.getTime()) ? null : started;
}

/// Online duration in seconds. LeaseTime is remaining DHCP time, not connection time.
export function connectionSeconds(device: Record<string, unknown>, now: Date): number | null {
  const associated = positiveSeconds(device['AssociatedTime']);
  if (associated !== null) return associated;
  const started = accessRecordAt(device['AccessRecord']);
  if (started === null) return null;
  const seconds = Math.round((now.getTime() - started.getTime()) / 1000);
  return seconds >= 0 ? seconds : null;
}
