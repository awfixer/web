import { defineField, defineType } from "sanity";

export const productEmbed = defineType({
  name: "productEmbed",
  title: "Product embed",
  type: "object",
  fields: [
    defineField({
      name: "product",
      type: "reference",
      to: [{ type: "product" }],
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "eyebrow",
      type: "string",
      initialValue: "From the shop",
    }),
    defineField({
      name: "blurb",
      type: "text",
      rows: 2,
      description:
        "Optional marketing copy. Overrides the synced Medusa description on Noise.",
    }),
    defineField({
      name: "showPrice",
      type: "boolean",
      initialValue: true,
    }),
  ],
  preview: {
    select: { title: "product.title", subtitle: "blurb" },
  },
});

export const pullQuote = defineType({
  name: "pullQuote",
  title: "Pull quote",
  type: "object",
  fields: [
    defineField({
      name: "quote",
      type: "text",
      rows: 3,
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "attribution",
      type: "string",
    }),
  ],
  preview: {
    select: { title: "quote", subtitle: "attribution" },
  },
});

export const yell = defineType({
  name: "yell",
  title: "Yell",
  type: "object",
  fields: [
    defineField({
      name: "text",
      type: "text",
      rows: 3,
      validation: (Rule) => Rule.required(),
    }),
  ],
  preview: {
    select: { title: "text" },
  },
});

export const imageBlock = defineType({
  name: "imageBlock",
  title: "Image",
  type: "object",
  fields: [
    defineField({
      name: "image",
      type: "image",
      options: { hotspot: true },
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "alt",
      type: "string",
      title: "Alt text",
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "caption",
      type: "string",
    }),
  ],
  preview: {
    select: { title: "caption", subtitle: "alt", media: "image" },
  },
});
