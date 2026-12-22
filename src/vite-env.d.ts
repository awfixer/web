/// <reference types="vite/client" />
/// <reference types="filesystem-routing/types" />
/// <reference types="@solidjs/vite-plugin/boundary-modules" />

declare const __APP_RELEASE__: string;

declare module "virtual:document-assets" {
  export const appCss: string;
  export const themeScript: string;
  export const routeCss: Record<string, string>;
}
