import type { JSX } from "@solidjs/web";

export default function AccountPanel(props: {
  id: string;
  title: string;
  wide?: boolean;
  badge?: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <section
      class={["account-panel", { "account-panel-wide": props.wide === true }]}
      aria-labelledby={props.id}
    >
      <header class="account-panel-head">
        <h3 id={props.id}>{props.title}</h3>
        {props.badge}
      </header>
      {props.children}
    </section>
  );
}
