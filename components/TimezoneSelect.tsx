import type { ComponentProps } from "react";
import { timezoneChoices } from "@/lib/timezones";

/**
 * A facility's timezone as a list (lib/timezones.ts says why). `value` is the
 * zone on file, or the default for a new facility; it is drawn chosen. Any
 * other prop goes to the <select>, so it takes id, name, className and
 * aria-describedby like a box.
 *
 *   <TimezoneSelect id="timezone" name="timezone" className="field" value={f.timezone} />
 */
export default function TimezoneSelect({ value, ...rest }: Omit<ComponentProps<"select">, "value" | "defaultValue" | "children"> & { value: string }) {
  const { saved, common, regions } = timezoneChoices(value);
  return (
    <select {...rest} defaultValue={value}>
      {saved && <option value={saved.value}>{saved.label}</option>}
      <optgroup label="United States and Canada">
        {common.map((z) => (
          <option key={z.value} value={z.value}>
            {z.label}
          </option>
        ))}
      </optgroup>
      {regions.map((r) => (
        <optgroup key={r.label} label={r.label}>
          {r.zones.map((z) => (
            <option key={z.value} value={z.value}>
              {z.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
