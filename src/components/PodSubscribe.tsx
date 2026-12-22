import { podShow } from "../lib/pod";
import { dashRedirectUrl } from "../lib/hosts";
import { currentHostname } from "../lib/runtime-url";

export default function PodSubscribe() {
  return (
    <div class="pod-subscribe-guest">
      <p class="pod-fine">{podShow.updates.subscribe.body}</p>
      <div class="pod-actions">
        <a
          href={dashRedirectUrl(podShow.updates.subscribe.buttonHref, currentHostname())}
          class="pod-button pod-button-primary"
        >
          {podShow.updates.subscribe.buttonLabel}
        </a>
      </div>
      <p class="pod-fine">{podShow.updates.subscribe.footnote}</p>
    </div>
  );
}
