import { For } from "solid-js";

/**
 * Pod document specimens. Drawn in the same stylesheet as the words, on the
 * theory that a document should look like a document. Not real documents;
 * real formats. Decorative: the visible figcaption carries the meaning.
 */

const CLAUSE_ROWS: Array<readonly [number, number]> = [
  [132, 520],
  [162, 560],
  [192, 500],
  [222, 545],
  [252, 430],
  [392, 540],
  [422, 515],
  [452, 560],
  [482, 380],
  [580, 480],
  [610, 300],
];

const SIGNATURE_ROWS: Array<readonly [number, number]> = [
  [132, 520],
  [162, 560],
  [192, 500],
  [222, 545],
  [252, 430],
  [552, 540],
  [582, 515],
  [612, 560],
];

function DocRows(props: { rows: Array<readonly [number, number]> }) {
  return (
    <For each={props.rows}>
      {([y, width]) => (
        <rect
          x="40"
          y={y}
          width={width}
          height="4"
          style={{ fill: "var(--pod-soft)" }}
        />
      )}
    </For>
  );
}

function ClauseSpecimen() {
  return (
    <g>
      <text
        x="40"
        y="88"
        style={{ "font-family": "var(--font-mono)" }}
        font-size="21"
        font-weight="700"
        fill="currentColor"
      >
        specimen i — clause 9(b)
      </text>

      <DocRows rows={CLAUSE_ROWS.slice(0, 5)} />

      {/* The bar, and the only fact that matters about the bar. */}
      <rect x="40" y="296" width="560" height="30" fill="currentColor" />
      <text
        x="40"
        y="358"
        style={{ "font-family": "var(--font-mono)" }}
        font-size="17"
        fill="currentColor"
      >
        redacted by: the landlord
      </text>

      <DocRows rows={CLAUSE_ROWS.slice(5, 9)} />

      <text
        x="40"
        y="544"
        style={{ "font-family": "var(--font-mono)" }}
        font-size="19"
        fill="currentColor"
      >
        the assignment survives the lease.
      </text>

      <DocRows rows={CLAUSE_ROWS.slice(9)} />

      <line
        x1="40"
        y1="706"
        x2="280"
        y2="706"
        style={{ stroke: "var(--pod-soft)" }}
        stroke-width="2"
      />
      <text
        x="40"
        y="742"
        style={{ "font-family": "var(--font-mono)" }}
        font-size="16"
        fill="currentColor"
      >
        signed in four seconds
      </text>
      <text
        x="600"
        y="742"
        text-anchor="end"
        style={{ "font-family": "var(--font-mono)" }}
        font-size="16"
        fill="currentColor"
      >
        page 90 of 90
      </text>
    </g>
  );
}

function SignatureSpecimen() {
  return (
    <g>
      <text
        x="40"
        y="88"
        style={{ "font-family": "var(--font-mono)" }}
        font-size="21"
        font-weight="700"
        fill="currentColor"
      >
        specimen ii — the signature
      </text>

      <DocRows rows={SIGNATURE_ROWS.slice(0, 5)} />

      {/* The scrawl. Geometry is the decoration. */}
      <polyline
        points="60,330 90,296 112,338 152,288 182,340 212,306 244,330 276,300"
        fill="none"
        stroke="currentColor"
        stroke-width="5"
        stroke-linecap="square"
        stroke-linejoin="miter"
      />
      <line
        x1="40"
        y1="372"
        x2="440"
        y2="372"
        style={{ stroke: "var(--pod-soft)" }}
        stroke-width="2"
      />
      <text
        x="40"
        y="408"
        style={{ "font-family": "var(--font-mono)" }}
        font-size="18"
        fill="currentColor"
      >
        agreed and accepted
      </text>

      {/* Initials: four boxes, all used. */}
      <rect x="40" y="456" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" />
      <rect x="94" y="456" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" />
      <rect x="148" y="456" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" />
      <rect x="202" y="456" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" />
      <rect x="52" y="468" width="10" height="10" fill="currentColor" />
      <rect x="106" y="468" width="10" height="10" fill="currentColor" />
      <rect x="160" y="468" width="10" height="10" fill="currentColor" />
      <rect x="214" y="468" width="10" height="10" fill="currentColor" />
      <text
        x="260"
        y="480"
        style={{ "font-family": "var(--font-mono)" }}
        font-size="17"
        fill="currentColor"
      >
        initials: four, matching
      </text>

      <DocRows rows={SIGNATURE_ROWS.slice(5)} />

      <text
        x="40"
        y="690"
        style={{ "font-family": "var(--font-mono)" }}
        font-size="17"
        fill="currentColor"
      >
        duration of signature: four seconds
      </text>
      <text
        x="40"
        y="722"
        style={{ "font-family": "var(--font-mono)" }}
        font-size="17"
        fill="currentColor"
      >
        capacity in which signed: all of them
      </text>
    </g>
  );
}

export function PodDocumentArt(props: { variant: "clause" | "signature" }) {
  return (
    <svg
      class="pod-doc-art"
      viewBox="0 0 640 800"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {props.variant === "clause" ? <ClauseSpecimen /> : <SignatureSpecimen />}
    </svg>
  );
}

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
