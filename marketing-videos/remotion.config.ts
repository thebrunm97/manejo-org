import { Config } from "@remotion/cli/config";

Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
// Em ambientes sem download do Chrome, aponte para um Chromium local:
// REMOTION_BROWSER=/caminho/do/chrome npm run render:reel01
if (process.env.REMOTION_BROWSER) {
  Config.setBrowserExecutable(process.env.REMOTION_BROWSER);
}
