import { Show } from "solid-js";

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
};

export default function AccountTime(props: {
  value: string | Date | null;
  fallback?: string;
}) {
  const iso = () => {
    const value = props.value;
    if (!value) return null;
    return value instanceof Date ? value.toISOString() : value;
  };

  return (
    <Show when={iso()} fallback={<span>{props.fallback ?? "—"}</span>}>
      {(value) => (
        <time datetime={value()}>
          {new Date(value()).toLocaleDateString(undefined, DATE_FORMAT)}
        </time>
      )}
    </Show>
  );
}
