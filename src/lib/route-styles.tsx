import { onSettled } from "solid-js";

// Route-level styles are inlined server-side by Document. On client-side
// navigation, inject the destination route's stylesheet once (same order as
// SSR: after the global stylesheet) so SPA navigation looks identical to a
// full page load without an extra render-blocking request.
export default function RouteStyles(props: { id: string; css: string }) {
  onSettled(() => {
    if (document.querySelector(`style[data-route-css="${props.id}"]`)) return;
    const style = document.createElement("style");
    style.dataset.routeCss = props.id;
    style.textContent = props.css;
    document.head.append(style);
  });
  return null;
}
