export function ArrowUpRight() {
  return (
    <svg
      class="icon-arrow"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3.5 12.5 12.5 3.5M5.5 3.5h7v7"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="square"
      />
    </svg>
  );
}

export function ArrowLeft() {
  return (
    <svg
      class="icon-arrow"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12.5 8h-9M7.5 4l-4 4 4 4"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="square"
      />
    </svg>
  );
}

/** Solid square used as the acw mark in the nav and auth shells. */
export function SquareIcon() {
  return (
    <svg width="13" height="14" viewBox="0 0 13 14" fill="none" aria-hidden="true">
      <rect x="0" y="0.2" width="12.8" height="12.8" fill="currentColor" />
    </svg>
  );
}

/** Eight-point star; the nav wheel's mark and the auth dial's center. */
export function StarIcon(props: { class?: string } = {}) {
  return (
    <svg
      class={props.class}
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9 4.9 19.1"
        stroke="currentColor"
        stroke-width="1.6"
      />
    </svg>
  );
}
