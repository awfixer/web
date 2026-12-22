import { defineArrayMember, defineField } from "sanity";

/**
 * Shared rich body for Noise posts, legal pages, and marketing pages.
 * Keeping the block list in one place means every content type gets the same
 * editor experience and the same storefront renderer (`NoiseBlocks`).
 */
export function contentBodyField(
  options: { name?: string; title?: string; description?: string } = {},
) {
  const { name = "body", title = "Body", description } = options;
  return defineField({
    name,
    title,
    ...(description ? { description } : {}),
    type: "array",
    of: [
      defineArrayMember({
        type: "block",
        styles: [
          { title: "Normal", value: "normal" },
          { title: "Heading 1", value: "h1" },
          { title: "Heading 2", value: "h2" },
          { title: "Heading 3", value: "h3" },
          { title: "Quote", value: "blockquote" },
        ],
        lists: [
          { title: "Bullet", value: "bullet" },
          { title: "Numbered", value: "number" },
        ],
        marks: {
          decorators: [
            { title: "Strong", value: "strong" },
            { title: "Emphasis", value: "em" },
            { title: "Code", value: "code" },
          ],
          annotations: [
            {
              title: "Link",
              name: "link",
              type: "object",
              fields: [
                defineField({
                  name: "href",
                  title: "URL",
                  type: "url",
                  validation: (Rule) => Rule.required(),
                }),
                defineField({
                  name: "blank",
                  title: "Open in new tab",
                  type: "boolean",
                  initialValue: true,
                }),
              ],
            },
          ],
        },
      }),
      defineArrayMember({ type: "imageBlock" }),
      defineArrayMember({ type: "productEmbed" }),
      defineArrayMember({ type: "sponsoredLinks" }),
      defineArrayMember({ type: "pullQuote" }),
      defineArrayMember({ type: "yell" }),
    ],
  });
}
