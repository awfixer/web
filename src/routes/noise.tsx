import { createFileRoute } from "@tanstack/solid-router";

import { AppOutlet } from "../components/AppRouter";
import RouteStyles from "../lib/route-styles";
import noiseCss from "../styles/noise.css?raw";

export const Route = createFileRoute("/noise")({
  component: NoiseLayout,
});

function NoiseLayout() {
  return (
    <>
      <RouteStyles id="noise" css={noiseCss} />
      <AppOutlet />
    </>
  );
}
