export default function PodSubscribe() {
  return (
    <div class="pod-subscribe-guest">
      <p class="pod-fine">
        Email updates are managed through an acw account. Open Account, then
        turn on The Podcast under Notifications. Low volume.
      </p>
      <div class="pod-actions">
        <a href="/account" class="pod-button pod-button-primary">
          Manage pod emails
        </a>
        <a href="/signup?redirect=%2Faccount" class="pod-link">
          Create an account
        </a>
      </div>
    </div>
  );
}
