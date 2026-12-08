import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import { Composition } from "remotion";
import { Reel01, reel01Default, REEL01_DURATION } from "./compositions/Reel01";

export const Root: React.FC = () => (
  <>
    <Composition
      id="Reel01"
      component={Reel01}
      durationInFrames={REEL01_DURATION}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={reel01Default}
    />
  </>
);
