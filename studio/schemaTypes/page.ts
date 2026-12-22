import { defineField, defineType } from "sanity";

import { contentBodyField } from "./content";

export const page = defineType({
  name: "page",
  title: "Marketing page",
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
      name: "kicker",
      type: "string",
      description: "Short label above the headline, e.g. PRODUCT, LAUNCH, NOTE.",
    }),
    defineField({
      name: "dek",
      type: "text",
      rows: 2,
      description: "Lead paragraph shown under the page title.",
    }),
    defineField({
      name: "updatedAt",
      title: "Last updated",
      type: "datetime",
      initialValue: () => new Date().toISOString(),
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "coverImage",
      type: "image",
      options: { hotspot: true },
      fields: [
        defineField({
          name: "alt",
          type: "string",
          title: "Alt text",
          validation: (Rule) => Rule.required(),
        }),
        defineField({ name: "caption", type: "string" }),
      ],
    }),
    contentBodyField({
      description:
        "Marketing copy and product storytelling. Insert a product embed to link to the matching purchase page at /shop/item/<handle>.",
    }),
  ],
  orderings: [
    {
      title: "Updated, newest first",
      name: "updatedDesc",
      by: [{ field: "updatedAt", direction: "desc" }],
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
      subtitle: "kicker",
      media: "coverImage",
    },
  },
});
