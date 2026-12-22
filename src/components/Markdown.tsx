import { For } from "solid-js";

import type { MarkdownBlock } from "../lib/markdown";

export default function Markdown(props: { blocks: MarkdownBlock[] }) {
  return (
    <For each={props.blocks}>
      {(block) =>
        block.type === "heading" ? (
          block.level === 1 ? (
            <h1>{block.text}</h1>
          ) : block.level === 2 ? (
            <h2>{block.text}</h2>
          ) : (
            <h3>{block.text}</h3>
          )
        ) : (
          <p>{block.text}</p>
        )
      }
    </For>
  );
}
