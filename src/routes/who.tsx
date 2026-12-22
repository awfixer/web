import { createFileRoute } from "@tanstack/solid-router";

import Markdown from "../components/Markdown";
import { parseMarkdown } from "../lib/markdown";
import { pageHead } from "../lib/meta";
import aboutMarkdown from "../../content/about.md?raw";

const aboutBlocks = parseMarkdown(aboutMarkdown);

export const Route = createFileRoute("/who")({
  head: () =>
    pageHead(
      "Who is ACW - acw",
      "who acw is, in his own words: a fixer, a hacker, and a builder making things for the love of the game.",
    ),
  component: AboutPage,
});

function AboutPage() {
  return (
    <main class="doc-page who-page">
      <div class="doc-rail caps">
        <span>acw / who</span>
        <span>profile</span>
      </div>
      <article class="doc-article">
        <header class="doc-header">
          <p class="doc-kicker caps">Who</p>
          <h1>Who is ACW</h1>
        </header>
        <div class="prose prose-columns">
          <Markdown blocks={aboutBlocks} />
        </div>
      </article>
    </main>
  );
}
