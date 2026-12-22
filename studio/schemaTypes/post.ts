import { defineArrayMember, defineField, defineType } from "sanity";

import { contentBodyField } from "./content";

export const post = defineType({
  name: "post",
  title: "Noise post",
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
      description: "Short label above the headline, e.g. DISPATCH, RANT, SHOP.",
    }),
    defineField({
      name: "dek",
      type: "text",
      rows: 2,
      description: "One-line summary shown on the Noise index.",
    }),
    defineField({
      name: "publishedAt",
      type: "datetime",
      initialValue: () =>
        new Date().toISOString(),
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "updatedAt",
      type: "datetime",
    }),
    defineField({
      name: "author",
      type: "string",
      initialValue: "acw",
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
    defineField({
      name: "tags",
      type: "array",
      of: [defineArrayMember({ type: "string" })],
      options: { layout: "tags" },
    }),
    defineField({
      name: "featured",
      type: "boolean",
      description: "Pin as the lead story on /noise",
      initialValue: false,
    }),
    defineField({
      name: "membersOnly",
      type: "boolean",
      description:
        "Require sign-in to read this story even when site login gating is off",
      initialValue: false,
    }),
    defineField({
      name: "sponsored",
      type: "boolean",
      description: "Mark as sponsored content",
      initialValue: false,
    }),
    contentBodyField(),
  ],
  orderings: [
    {
      title: "Published, newest first",
      name: "publishedDesc",
      by: [{ field: "publishedAt", direction: "desc" }],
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
