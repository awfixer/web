import { defineField, defineType } from "sanity";

import { contentBodyField } from "./content";

export const legalPage = defineType({
  name: "legalPage",
  title: "Legal page",
  type: "document",
  fields: [
    defineField({
      name: "title",
      type: "string",
      validation: (Rule) => Rule.required().max(140),
    }),
    defineField({
      name: "slug",
      type: "slug",
      options: { source: "title", maxLength: 96 },
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "dek",
      type: "text",
      rows: 2,
      description:
        "One-line summary shown on /legal and as the meta description.",
    }),
    defineField({
      name: "updatedAt",
      title: "Last updated",
      type: "datetime",
      initialValue: () => new Date().toISOString(),
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "order",
      title: "Sort order",
      type: "number",
      description:
        "Optional order on /legal. Lower numbers come first; ties sort by title.",
    }),
    contentBodyField({
      description:
        "Legal copy. Supports headings, lists, links, images, and quotes.",
    }),
  ],
  orderings: [
    {
      title: "Sort order",
      name: "sortOrder",
      by: [
        { field: "order", direction: "asc" },
        { field: "title", direction: "asc" },
      ],
    },
    {
      title: "Title, A–Z",
      name: "titleAsc",
      by: [{ field: "title", direction: "asc" }],
    },
  ],
  preview: {
    select: {
      title: "title",
      subtitle: "dek",
    },
  },
});
