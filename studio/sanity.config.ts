import { defineConfig } from "sanity";
import { structureTool } from "sanity/structure";

import { schemaTypes } from "./schemaTypes";

const projectId =
  process.env.SANITY_STUDIO_PROJECT_ID || "dsjkd3nk";
const dataset = process.env.SANITY_STUDIO_DATASET || "production";

export default defineConfig({
  name: "default",
  title: "acw — studio",
  projectId,
  dataset,
  plugins: [
    structureTool({
      structure: (S) =>
        S.list()
          .title("Content")
          .items([
            S.listItem()
              .title("Noise posts")
              .child(S.documentTypeList("post").title("Noise posts")),
            S.listItem()
              .title("Noise settings")
              .child(
                S.document()
                  .schemaType("noiseSettings")
                  .documentId("noiseSettings")
                  .title("Noise settings"),
              ),
            S.divider(),
            S.listItem()
              .title("Legal pages")
              .child(S.documentTypeList("legalPage").title("Legal pages")),
            S.listItem()
              .title("Marketing pages")
              .child(S.documentTypeList("page").title("Marketing pages")),
            S.divider(),
            S.listItem()
              .title("Products (synced from Medusa)")
              .child(
                S.documentTypeList("product").title(
                  "Products (synced from Medusa)",
                ),
              ),
          ]),
    }),
  ],
  schema: {
    types: schemaTypes,
  },
  document: {
    // noiseSettings is a singleton with a fixed document id and product is
    // owned by the Medusa sync — neither may be created by hand, or
    // `*[_type == "noiseSettings"][0]` reads become nondeterministic.
    newDocumentOptions: (prev) =>
      prev.filter(
        (template) =>
          !["noiseSettings", "product"].includes(template.templateId),
      ),
    productionUrl: async (prev, context) => {
      const base = "https://acw.rest";
      const { document } = context;
      // The site reads published documents only; a draft's preview link would
      // 404, so drafts keep Sanity's default link.
      if (document._id.startsWith("drafts.")) return prev;
      const slug = (document.slug as { current?: string } | undefined)
        ?.current;
      if (document._type === "post") {
        return slug ? `${base}/noise/${encodeURIComponent(slug)}` : `${base}/noise`;
      }
      if (document._type === "noiseSettings") return `${base}/noise`;
      if (document._type === "legalPage") {
        return slug ? `${base}/legal/${encodeURIComponent(slug)}` : `${base}/legal`;
      }
      if (document._type === "page") {
        return slug ? `${base}/pages/${encodeURIComponent(slug)}` : `${base}/shop`;
      }
      if (document._type === "product") {
        const handle = (document as { handle?: unknown }).handle;
        if (typeof handle === "string" && handle) {
          return `${base}/shop/item/${encodeURIComponent(handle)}`;
        }
        return `${base}/shop`;
      }
      return prev;
    },
  },
});
