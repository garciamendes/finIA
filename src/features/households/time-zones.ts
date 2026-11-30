import "server-only";

/** IANA time zones known to the server runtime, plus `include` if missing. */
export function listTimeZones(include?: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone");
  return include && !zones.includes(include) ? [...zones, include].sort() : zones;
}
