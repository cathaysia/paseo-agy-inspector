import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/react-vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const exactAlias = (find: string | RegExp, replacement: string) => ({ find, replacement });

const config: StorybookConfig = {
  stories: ["../stories/**/*.stories.@(ts|tsx)", "../stories/**/*.mdx"],
  core: {
    disableProjectJson: true,
  },
  addons: ["@storybook/addon-docs", "@storybook/addon-a11y", "@storybook/addon-themes"],
  framework: {
    name: "@storybook/react-vite",
    options: {},
  },
  viteFinal: async (viteConfig) => ({
    ...viteConfig,
    resolve: {
      ...viteConfig.resolve,
      alias: [
        exactAlias(/^react-native$/, resolve(root, "node_modules/react-native-web")),
        exactAlias(/^@getpaseo\/plugin\/client\/ui$/, resolve(root, "stories/mocks/paseo-ui.tsx")),
        exactAlias(/^@getpaseo\/plugin\/client$/, resolve(root, "stories/mocks/paseo-client.ts")),
      ],
    },
    define: {
      ...viteConfig.define,
      global: "globalThis",
    },
  }),
};

export default config;
