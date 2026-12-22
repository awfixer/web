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
    productionUrl: async (prev, context) => {
      const base = "https://acw.rest";
      const { document } = context;
      if (document._type === "post") {
        const slug = (document.slug as { current?: string } | undefined)
          ?.current;
        return slug ? `${base}/noise/${slug}` : `${base}/noise`;
      }
      if (document._type === "noiseSettings") return `${base}/noise`;
      if (document._type === "legalPage") {
        const slug = (document.slug as { current?: string } | undefined)
          ?.current;
        return slug ? `${base}/legal/${slug}` : `${base}/legal`;
      }
      if (document._type === "page") {
        const slug = (document.slug as { current?: string } | undefined)
          ?.current;
        return slug ? `${base}/pages/${slug}` : `${base}/shop`;
      }
      return prev;
    },
  },
});
