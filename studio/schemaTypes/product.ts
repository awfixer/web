import { defineField, defineType } from "sanity";

/**
 * Read-only mirror of a Medusa product. The one-way sync in
 * `medusa/src/lib/sanity-sync.ts` owns these fields; edit marketing copy in a
 * `productEmbed` block inside a Noise post instead.
 */
export const product = defineType({
  name: "product",
  title: "Product (Medusa sync)",
  type: "document",
  fields: [
    defineField({
      name: "medusaId",
      title: "Medusa ID",
      type: "string",
      readOnly: true,
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "title",
      type: "string",
      readOnly: true,
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "handle",
      type: "string",
      readOnly: true,
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: "description",
      type: "text",
      rows: 4,
      readOnly: true,
    }),
    defineField({
      name: "thumbnail",
      type: "url",
      readOnly: true,
    }),
    defineField({
      name: "price",
      type: "number",
      readOnly: true,
    }),
    defineField({
      name: "currency",
      type: "string",
      readOnly: true,
    }),
    defineField({
      name: "status",
      type: "string",
      readOnly: true,
    }),
    defineField({
      name: "isTestItem",
      title: "Test item",
      type: "boolean",
      readOnly: true,
    }),
    defineField({
      name: "medusaUpdatedAt",
      title: "Medusa updated at",
      type: "datetime",
      readOnly: true,
    }),
    defineField({
      name: "syncedAt",
      title: "Synced at",
      type: "datetime",
      readOnly: true,
    }),
  ],
  preview: {
    select: {
      title: "title",
      subtitle: "handle",
    },
  },
});
