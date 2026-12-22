// Diagnostics-budget fixture: the only component test that asserts reactive
// hygiene directly (expectRerunBudget / toHaveNoWaste). No route renders it;
// keep it when editing the reactivity rules the repo enforces.
import { createSignal } from "solid-js";

export default function Counter() {
  const [count, setCount] = createSignal(0);
  return (
    <button
      class="increment"
      onClick={() => setCount(count() + 1)}
      type="button"
    >
      Clicks: {count()}
    </button>
  );
}
