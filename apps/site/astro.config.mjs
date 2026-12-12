import { satteri } from "@astrojs/markdown-satteri"
import sitemap from "@astrojs/sitemap"
import { defineConfig } from "astro/config"
import { cifrasEnMarkdown } from "./scripts/catalogo.mjs"

export default defineConfig({
  site: "https://rutinaclub.com",
  output: "static",
  trailingSlash: "never",
  build: { format: "file", inlineStylesheets: "always" },
  // Los borradores legales y la 404 no van al sitemap (llevan noindex).
  integrations: [sitemap({ filter: (url) => !/\/(terminos|privacidad|404)$/.test(new URL(url).pathname) })],
  // Las guías escriben {{ejercicios}} y {{alimentos}}: salen del seed del catálogo en cada build.
  markdown: { processor: satteri({ mdastPlugins: [cifrasEnMarkdown] }) },
  devToolbar: { enabled: false },
})
