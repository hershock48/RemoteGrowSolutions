import Notice from "./Notice";

/**
 * Boxes for the run forms (Start the run, Record the harvest, Correct this
 * run). A refusal from the server is shown under the box it is about, tied
 * to it with aria-describedby and aria-invalid, as a Notice, which takes
 * focus when it appears. What was typed comes back through KeepTyped.
 */

export function BoxError({ id, text }: { id: string; text: string | null }) {
  if (!text) return null;
  return (
    <div id={id} className="mt-2">
      <Notice tone="error">{text}</Notice>
    </div>
  );
}

export function RunDate({ id, label, hint, error, defaultValue, min, max }: { id: string; label: string; hint?: string; error: string | null; defaultValue?: string; min?: string; max?: string }) {
  const described = [hint ? `${id}-hint` : "", error ? `${id}-err` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {/* min and max only steer the phone's date picker; the server judges the date. */}
      <input id={id} name={id} type="date" className="field" defaultValue={defaultValue} min={min && (!max || min <= max) ? min : undefined} max={max} aria-invalid={error ? true : undefined} aria-describedby={described} />
      {hint && (
        <span id={`${id}-hint`} className="hint">
          {hint}
        </span>
      )}
      <BoxError id={`${id}-err`} text={error} />
    </div>
  );
}
