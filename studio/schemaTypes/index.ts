import { imageBlock, productEmbed, pullQuote, yell } from "./blocks";
import { legalPage } from "./legalPage";
import { noiseSettings } from "./noiseSettings";
import { page } from "./page";
import { post } from "./post";
import { product } from "./product";
import { sponsoredLink, sponsoredLinks } from "./sponsored";

export const schemaTypes = [
  post,
  noiseSettings,
  legalPage,
  page,
  product,
  productEmbed,
  sponsoredLink,
  sponsoredLinks,
  pullQuote,
  yell,
  imageBlock,
];
