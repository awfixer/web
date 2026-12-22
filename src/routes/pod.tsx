import { createFileRoute } from "@tanstack/solid-router";

import { AppOutlet } from "../components/AppRouter";
import RouteStyles from "../lib/route-styles";
import podCss from "../styles/pod.css?raw";

export const Route = createFileRoute("/pod")({
  component: PodLayout,
});

function PodLayout() {
  return (
    <>
      <RouteStyles id="pod" css={podCss} />
      <AppOutlet />
    </>
  );
}
