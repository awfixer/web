import aboutMarkdown from "../../content/about.md?raw";
import { parseMarkdown } from "./markdown";
import { places } from "./places";
import { podEpisodeState, podEpisodes } from "./pod";
import type { ShopProduct } from "./shop-types";

export interface SiteIndexEntry {
  title: string;
  href: string;
  description: string;
  tag?: string;
}

export interface SiteIndexSection {
  id: string;
  title: string;
  description?: string;
  entries: SiteIndexEntry[];
}

export interface SiteIndex {
  title: string;
  summary: string;
  note: string;
  sections: SiteIndexSection[];
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function aboutSummary(): string {
  const paragraph = parseMarkdown(aboutMarkdown).find(
    (block) => block.type === "paragraph",
  );
  return paragraph?.type === "paragraph"
    ? collapseWhitespace(paragraph.text)
    : "acw is austin's corner of the internet.";
}

export const siteSummary = aboutSummary();

const pagesSection: SiteIndexSection = {
  id: "pages",
  title: "Pages",
  description: "The main pages of acw.rest.",
  entries: [
    {
      title: "Home",
      href: "/",
      description: "the front door: acw, and a link to @awfixer on x.",
    },
    {
      title: "ACW's doohickeys",
      href: "/doohickeys",
      description:
        "doohickeys built by acw for the love of the game — acwm, a window manager.",
    },
    {
      title: "Noise",
      href: "/noise",
      description:
        "a blog / newspaper / yelling at the interwebs, powered by Sanity.",
    },
    {
      title: "Places",
      href: "/places",
      description: "places logged by acw, with notes and a type badge.",
    },
    {
      title: "Curated Consumerism",
      href: "/things",
      description:
        "curated consumerism from the acw workshop, fulfilled by medusa. product pages live at /things/item/<handle>; sign in to add items to a cart.",
    },
    {
      title: "Legal",
      href: "/legal",
      description:
        "privacy, terms, and other legal documents, managed in sanity. individual pages live at /legal/<slug>.",
    },
    {
      title: "Pod",
      href: "/pod",
      description:
        "[the podcast]: a show about the fine print, the paperwork that takes rights away, and the people who walked away clean.",
    },
    {
      title: "Who is ACW",
      href: "/who",
      description: "who acw is, in his own words.",
    },
  ],
};

const podSection: SiteIndexSection = {
  id: "pod",
  title: "Pod episodes",
  description: "The trailer and season one episodes of [the podcast].",
  entries: podEpisodes.map((episode) => ({
    title: `${episode.number} / ${episode.title}`,
    href: `/pod/${episode.slug}`,
    description: episode.dek,
    tag: podEpisodeState(episode),
  })),
};

const placesSection: SiteIndexSection = {
  id: "places",
  title: "Places",
  description: "Individual place entries.",
  entries: places.map((place) => ({
    title: place.name,
    href: `/places/${place.slug}`,
    description: place.excerpt || "a logged place.",
    tag: place.type,
  })),
};

const accountSection: SiteIndexSection = {
  id: "account",
  title: "Account",
  description: "Sign-in and account-gated pages.",
  entries: [
    {
      title: "Dashboard",
      href: "https://dash.acw.rest/",
      description:
        "manage your profile, email verification, security, API keys, JWTs, one-time sign-in links, notification preferences, store credit, orders, addresses, saved cards, Cash App Pay, subscriptions, gift cards, and Kingdombot connections. Subscriptions for Base, Pro, and Max memberships live at dash.acw.rest/subscriptions.",
    },
    {
      title: "Sign in",
      href: "https://accounts.acw.rest/login",
      description:
        "sign in with email and password or a passkey; protected by turnstile and passkey MFA.",
    },
    {
      title: "Device authorization",
      href: "https://accounts.acw.rest/device",
      description:
        "approve or deny a CLI or app sign-in request with a device code.",
    },
    {
      title: "Sign up",
      href: "https://accounts.acw.rest/signup",
      description: "create an acw account.",
    },
    {
      title: "Support",
      href: "/support",
      description:
        "open a support ticket and follow the email-backed reply thread; redirects to sign in when signed out.",
    },
    {
      title: "Cart",
      href: "/cart",
      description:
        "the signed-in account's cart; redirects to sign in when signed out.",
    },
  ],
};

const optionalSection: SiteIndexSection = {
  id: "optional",
  title: "Optional",
  description: "Secondary pages and site metadata.",
  entries: [
    {
      title: "Credits",
      href: "/credits",
      description:
        "how acw is built: solidjs + tanstack on a cloudflare worker, written with deepseek v4.1 flash 1214.",
    },
    {
      title: "Index",
      href: "/index",
      description: "a human-readable rendering of llms.txt.",
    },
    {
      title: "llms.txt",
      href: "/llms.txt",
      description: "the generated markdown index of every page.",
    },
    {
      title: "Users",
      href: "/users",
      description:
        "demo user directory from the fullstack template; user pages live at /users/<id>.",
    },
  ],
};

export function buildShopItemsSection(
  products: readonly ShopProduct[],
): SiteIndexSection | undefined {
  if (products.length === 0) return undefined;

  return {
    id: "shop-items",
    title: "Curated Consumerism items",
    description:
      "Product pages from Curated Consumerism. Sign in to add items to a cart.",
    entries: products.map((product) => {
      const rawDescription = product.description
        ? collapseWhitespace(product.description)
        : "a shop item from the acw workshop.";
      const description =
        rawDescription.length > 180
          ? `${rawDescription.slice(0, 177).trimEnd()}…`
          : rawDescription;
      return {
        title: product.title,
        href: `/things/item/${product.handle}`,
        description,
        ...(product.isTestItem ? { tag: "Test item" } : {}),
      };
    }),
  };
}

export function buildSiteIndex(products: readonly ShopProduct[] = []): SiteIndex {
  const shopItems = buildShopItemsSection(products);
  return {
    title: "acw",
    summary: siteSummary,
    note: "Every page on acw.rest, rendered for humans at /index and generated as markdown at /llms.txt.",
    sections: [
      pagesSection,
      podSection,
      placesSection,
      ...(shopItems ? [shopItems] : []),
      accountSection,
      optionalSection,
    ],
  };
}

export const siteIndex = buildSiteIndex();

function escapeMarkdownText(value: string): string {
  return collapseWhitespace(value).replace(/([\\[\]])/g, "\\$1");
}

function escapeMarkdownUrl(value: string): string {
  return value
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/\s/g, "%20");
}

function absoluteHref(origin: string, href: string): string {
  if (/^https?:\/\//i.test(href)) return href;
  const base = origin.replace(/\/+$/, "");
  return `${base}${href.startsWith("/") ? "" : "/"}${href}`;
}

export function renderLlmsTxt(
  origin: string,
  index: SiteIndex = siteIndex,
): string {
  const lines: string[] = [
    `# ${escapeMarkdownText(index.title)}`,
    "",
    `> ${collapseWhitespace(index.summary)}`,
    "",
  ];

  if (index.note) {
    lines.push(collapseWhitespace(index.note), "");
  }

  for (const section of index.sections) {
    lines.push(`## ${escapeMarkdownText(section.title)}`, "");
    if (section.description) {
      lines.push(collapseWhitespace(section.description), "");
    }
    for (const entry of section.entries) {
      const href = escapeMarkdownUrl(absoluteHref(origin, entry.href));
      const description = entry.description
        ? `: ${collapseWhitespace(entry.description)}`
        : "";
      const tag = entry.tag ? ` (${collapseWhitespace(entry.tag)})` : "";
      lines.push(
        `- [${escapeMarkdownText(entry.title)}](${href})${description}${tag}`,
      );
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
