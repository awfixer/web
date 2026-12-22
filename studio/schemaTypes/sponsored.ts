import { defineArrayMember, defineField, defineType } from "sanity";

export const sponsoredLink = defineType({
  name: "sponsoredLink",
  title: "Sponsored link",
  type: "object",
  fields: [
    defineField({
      name: "label",
      type: "string",
      validation: (Rule) => Rule.required().max(80),
    }),
    defineField({
      name: "url",
      type: "url",
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "note",
      type: "string",
      description: "Optional short blurb shown beside the link.",
    }),
    defineField({
      name: "logo",
      type: "image",
      options: { hotspot: false },
    }),
    defineField({
      name: "active",
      type: "boolean",
      initialValue: true,
    }),
  ],
  preview: {
    select: { title: "label", subtitle: "url" },
  },
});

export const sponsoredLinks = defineType({
  name: "sponsoredLinks",
  title: "Sponsored links widget",
  type: "object",
  fields: [
    defineField({
      name: "title",
      type: "string",
      initialValue: "Sponsored links",
    }),
    defineField({
      name: "disclosure",
      type: "string",
      initialValue: "Paid placements",
    }),
    defineField({
      name: "links",
      type: "array",
      of: [defineArrayMember({ type: "sponsoredLink" })],
      validation: (Rule) => Rule.max(8),
    }),
  ],
  preview: {
    select: { title: "title", subtitle: "disclosure" },
  },
});
