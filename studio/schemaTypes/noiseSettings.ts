import { defineArrayMember, defineField, defineType } from "sanity";

export const noiseSettings = defineType({
  name: "noiseSettings",
  title: "Noise settings",
  type: "document",
  fields: [
    defineField({
      name: "title",
      type: "string",
      initialValue: "Noise",
    }),
    defineField({
      name: "tagline",
      type: "string",
      initialValue: "yelling at the interwebs",
    }),
    defineField({
      name: "loginGating",
      title: "Require login for Noise",
      type: "boolean",
      initialValue: false,
      description:
        "When enabled, visitors must sign in to read Noise posts and articles.",
    }),
    defineField({
      name: "loginGateMessage",
      type: "text",
      rows: 2,
      initialValue: "Noise is for account members. Sign in to keep reading.",
      // The server fallback only applies to nullish values; an emptied
      // message would gate readers with a blank panel.
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "sponsoredHeading",
      title: "Sponsored widget heading",
      type: "string",
      initialValue: "Sponsored links",
    }),
    defineField({
      name: "sponsoredDisclosure",
      title: "Sponsored widget disclosure",
      type: "string",
      initialValue: "Paid placements",
    }),
    defineField({
      name: "sponsoredLinks",
      title: "Sponsored links widget",
      type: "array",
      of: [defineArrayMember({ type: "sponsoredLink" })],
      validation: (Rule) => Rule.max(12),
    }),
  ],
  preview: {
    select: { title: "title" },
  },
});
