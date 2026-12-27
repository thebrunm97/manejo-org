import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "@fontsource/noto-color-emoji/400.css";
import "@fontsource/anton/400.css";
import "@fontsource/caveat/500.css";
import "@fontsource/caveat/700.css";
import { Composition } from "remotion";
import { CHAMADAS } from "./compositions/Chamadas";
import { buildTiming, Reel, type ReelProps } from "./compositions/Reel";
import { Tutorial, type Estilo, type VideoId } from "./compositions/Tutorial";
import tutorialMeta from "./generated/tutorial-meta.json";
import cfg from "./variants.json";

// Uma composição por público: Reel-certificacao, Reel-transicao, Reel-agroecologico
export const Root: React.FC = () => (
  <>
    {Object.entries(cfg.variants).map(([id, v]) => (
      <Composition
        key={id}
        id={`Reel-${id}`}
        component={Reel}
        durationInFrames={buildTiming(id).total}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ variant: id, ...cfg.common.props, ...v.props } as ReelProps}
      />
    ))}
    {(Object.keys(tutorialMeta) as VideoId[]).flatMap((video) =>
      (["foto", "desenho"] as Estilo[]).map((estilo) => (
        <Composition
          key={`${video}-${estilo}`}
          id={`Tutorial-${video}-${estilo}`}
          component={Tutorial}
          durationInFrames={tutorialMeta[video].total}
          fps={30}
          width={1080}
          height={1920}
          defaultProps={{ video, estilo }}
        />
      )),
    )}
    {Object.entries(CHAMADAS).map(([id, C]) => (
      <Composition key={id} id={`Chamada-${id}`} component={C} durationInFrames={90} fps={30} width={1080} height={1920} />
    ))}
  </>
);
