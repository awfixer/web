import { For, Match, Show, Switch, createMemo } from "solid-js";


import { formatMoney } from "../lib/money";
import {
  sanityImageUrl,
  type NoiseBlock,
  type NoiseMarkDef,
  type NoiseProduct,
  type NoiseSponsoredLink,
  type NoiseSpan,
} from "../lib/noise";
import { ArrowUpRight } from "./Arrow";
import AppLink from "./AppLink";

export function SponsoredLinksWidget(props: {
  title?: string | null;
  disclosure?: string | null;
  links?: NoiseSponsoredLink[] | null;
}) {
  const activeLinks = createMemo(() =>
    (props.links ?? []).filter((link) => link.active !== false),
  );

  return (
    <Show when={activeLinks().length > 0}>
      <aside class="noise-widget">
        <header class="noise-widget-head">
          <h2 class="caps">{props.title || "Sponsored links"}</h2>
          <Show when={props.disclosure}>
            {(disclosure) => <span class="caps">{disclosure()}</span>}
          </Show>
        </header>
        <ul class="noise-widget-list">
          <For each={activeLinks()}>
            {(link) => (
              <li>
                <a
                  class="noise-widget-link"
                  href={link.url}
                  target="_blank"
                  rel="sponsored noopener noreferrer"
                >
                  <Show when={sanityImageUrl(link.logoUrl, 96)}>
                    {(src) => (
                      <img
                        src={src()}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    )}
                  </Show>
                  <span class="noise-widget-copy">
                    <span class="noise-widget-label">{link.label}</span>
                    <Show when={link.note}>
                      {(note) => <span class="noise-widget-note">{note()}</span>}
                    </Show>
                  </span>
                  <span class="noise-widget-arrow" aria-hidden="true">
                    <ArrowUpRight />
                  </span>
                </a>
              </li>
            )}
          </For>
        </ul>
      </aside>
    </Show>
  );
}

function renderSpan(span: NoiseSpan, markDefs: NoiseMarkDef[]) {
  let node = <>{span.text ?? ""}</>;
  for (const mark of span.marks ?? []) {
    if (mark === "strong") {
      node = <strong>{node}</strong>;
    } else if (mark === "em") {
      node = <em>{node}</em>;
    } else if (mark === "code") {
      node = <code>{node}</code>;
    } else {
      const definition = markDefs.find((markDef) => markDef._key === mark);
      if (definition?._type === "link" && definition.href) {
        const newTab = definition.blank !== false;
        node = (
          <a
            href={definition.href}
            target={newTab ? "_blank" : undefined}
            rel={newTab ? "noopener noreferrer" : undefined}
          >
            {node}
          </a>
        );
      }
    }
  }
  return node;
}

function Inline(props: {
  children?: NoiseSpan[] | null;
  markDefs?: NoiseMarkDef[] | null;
}) {
  return (
    <For each={props.children ?? []}>
      {(span) => renderSpan(span, props.markDefs ?? [])}
    </For>
  );
}

function NoiseProductCard(props: { block: NoiseBlock; product: NoiseProduct }) {
  const description = () =>
    props.block.blurb ||
    props.product.description ||
    "A small object from the acw workshop.";
  const price = () => {
    if (props.block.showPrice === false || props.product.price == null) {
      return null;
    }
    return formatMoney(props.product.price, props.product.currency || "usd");
  };

  return (
    <aside class="noise-product">
      <AppLink
        to="/things/item/$handle"
        params={{ handle: props.product.handle }}
        class="noise-product-link"
      >
        <Show
          when={props.product.thumbnail}
          fallback={<div class="noise-product-placeholder">acw</div>}
        >
          {(src) => (
            <img
              src={src()}
              alt={props.product.title}
              loading="lazy"
              decoding="async"
            />
          )}
        </Show>
        <span class="noise-product-copy">
          <span class="noise-kicker caps">
            {props.block.eyebrow || "From the shop"}
          </span>
          <span class="noise-product-title-row">
            <strong>{props.product.title}</strong>
            <Show when={props.product.isTestItem}>
              <span class="shop-test-badge caps">Test item</span>
            </Show>
          </span>
          <span class="noise-product-desc">{description()}</span>
          <span class="noise-product-foot">
            <Show when={price()}>
              {(label) => <span class="noise-product-price">{label()}</span>}
            </Show>
            <span class="noise-product-view caps">
              View item <ArrowUpRight />
            </span>
          </span>
        </span>
      </AppLink>
    </aside>
  );
}

function NoiseBlock(props: { block: NoiseBlock }) {
  return (
    <Switch>
      <Match when={props.block._type === "block"}>
        <Switch>
          <Match when={props.block.style === "blockquote"}>
            <blockquote class="noise-body-quote">
              <Inline
                children={props.block.children}
                markDefs={props.block.markDefs}
              />
            </blockquote>
          </Match>
          <Match when={props.block.style === "h1"}>
            <h2 class="noise-body-h1">
              <Inline
                children={props.block.children}
                markDefs={props.block.markDefs}
              />
            </h2>
          </Match>
          <Match when={props.block.style === "h2"}>
            <h2 class="noise-body-h2">
              <Inline
                children={props.block.children}
                markDefs={props.block.markDefs}
              />
            </h2>
          </Match>
          <Match when={props.block.style === "h3"}>
            <h3 class="noise-body-h3">
              <Inline
                children={props.block.children}
                markDefs={props.block.markDefs}
              />
            </h3>
          </Match>
          <Match when={true}>
            <p>
              <Inline
                children={props.block.children}
                markDefs={props.block.markDefs}
              />
            </p>
          </Match>
        </Switch>
      </Match>
      <Match when={props.block._type === "imageBlock"}>
        <figure class="noise-figure">
          <Show when={sanityImageUrl(props.block.imageUrl, 1600)}>
            {(src) => (
              <img
                src={src()}
                alt={props.block.alt ?? ""}
                width={props.block.imageWidth ?? undefined}
                height={props.block.imageHeight ?? undefined}
                loading="lazy"
                decoding="async"
              />
            )}
          </Show>
          <Show when={props.block.caption}>
            {(caption) => <figcaption>{caption()}</figcaption>}
          </Show>
        </figure>
      </Match>
      <Match when={props.block._type === "productEmbed"}>
        <Show when={props.block.product}>
          {(product) => (
            <NoiseProductCard block={props.block} product={product()} />
          )}
        </Show>
      </Match>
      <Match when={props.block._type === "sponsoredLinks"}>
        <SponsoredLinksWidget
          title={props.block.title}
          disclosure={props.block.disclosure}
          links={props.block.links ?? []}
        />
      </Match>
      <Match when={props.block._type === "pullQuote"}>
        <blockquote class="noise-pullquote">
          <p>{props.block.quote}</p>
          <Show when={props.block.attribution}>
            {(attribution) => <cite>{attribution()}</cite>}
          </Show>
        </blockquote>
      </Match>
      <Match when={props.block._type === "yell"}>
        <p class="noise-yell">{props.block.text}</p>
      </Match>
    </Switch>
  );
}

type NoiseGroup =
  | { type: "block"; block: NoiseBlock }
  | { type: "list"; ordered: boolean; blocks: NoiseBlock[] };

function groupBlocks(blocks: NoiseBlock[]): NoiseGroup[] {
  const groups: NoiseGroup[] = [];
  let index = 0;
  while (index < blocks.length) {
    const block = blocks[index]!;
    if (block._type === "block" && block.listItem) {
      const ordered = block.listItem === "number";
      const items: NoiseBlock[] = [];
      while (index < blocks.length) {
        const next = blocks[index]!;
        if (
          next._type === "block" &&
          next.listItem &&
          (next.listItem === "number") === ordered
        ) {
          items.push(next);
          index += 1;
        } else {
          break;
        }
      }
      groups.push({ type: "list", ordered, blocks: items });
    } else {
      groups.push({ type: "block", block });
      index += 1;
    }
  }
  return groups;
}

function NoiseList(props: { blocks: NoiseBlock[]; ordered: boolean }) {
  return (
    <Switch>
      <Match when={props.ordered}>
        <ol class="noise-body-list-group">
          <For each={props.blocks}>
            {(block) => (
              <li class="noise-body-list">
                <span class="noise-list-mark" aria-hidden="true">
                  —
                </span>
                <Inline children={block.children} markDefs={block.markDefs} />
              </li>
            )}
          </For>
        </ol>
      </Match>
      <Match when={!props.ordered}>
        <ul class="noise-body-list-group">
          <For each={props.blocks}>
            {(block) => (
              <li class="noise-body-list">
                <span class="noise-list-mark" aria-hidden="true">
                  •
                </span>
                <Inline children={block.children} markDefs={block.markDefs} />
              </li>
            )}
          </For>
        </ul>
      </Match>
    </Switch>
  );
}

export default function NoiseBlocks(props: { blocks: NoiseBlock[] }) {
  const groups = createMemo(() => groupBlocks(props.blocks));
  return (
    <For each={groups()}>
      {(group) =>
        group.type === "list" ? (
          <NoiseList blocks={group.blocks} ordered={group.ordered} />
        ) : (
          <NoiseBlock block={group.block} />
        )
      }
    </For>
  );
}
