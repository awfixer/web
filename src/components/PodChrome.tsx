export function PodWordmark() {
  return (
    <span class="pod-wordmark">
      <span class="pod-bracket" aria-hidden="true">
        [
      </span>
      the podcast
      <span class="pod-bracket" aria-hidden="true">
        ]
      </span>
    </span>
  );
}

export function PodSectionTitle(props: { id: string; label: string }) {
  return (
    <h2 id={props.id} class="pod-section-title">
      <span class="pod-bracket" aria-hidden="true">
        [
      </span>
      {props.label}
      <span class="pod-bracket" aria-hidden="true">
        ]
      </span>
    </h2>
  );
}
