import { LayerExtension, project, type Layer, type Viewport } from "@deck.gl/core";

/** Distances from the camera, as multiples of its distance to the map center, over which a vertex fades. */
export const DEPTH_FADE = { near: 0.85, far: 2.6, floor: 0.25 } as const;

type DepthFadeProps = { viewport: Viewport };

const uniformBlock = /* glsl */ `\
layout(std140) uniform depthFadeUniforms {
  float near;
  float far;
  float floor;
} depthFade;
`;

const depthFadeModule = {
  name: "depthFade",
  dependencies: [project],
  vs: uniformBlock,
  fs: uniformBlock,
  inject: {
    "vs:DECKGL_FILTER_COLOR": /* glsl */ `
    float depthFadeDistance = length(geometry.position.xyz - project.cameraPosition);
    color.a *= mix(1.0, depthFade.floor, smoothstep(depthFade.near, depthFade.far, depthFadeDistance));
    `,
  },
  getUniforms: (opts?: DepthFadeProps | object) => {
    if (!opts || !("viewport" in opts)) return {};
    const { cameraPosition, center } = opts.viewport;
    const focus = Math.hypot(
      cameraPosition[0]! - center[0]!,
      cameraPosition[1]! - center[1]!,
      cameraPosition[2]! - (center[2] ?? 0),
    );
    return {
      near: focus * DEPTH_FADE.near,
      far: focus * DEPTH_FADE.far,
      floor: DEPTH_FADE.floor,
    };
  },
  uniformTypes: { near: "f32", far: "f32", floor: "f32" },
} as const;

/**
 * Fades each vertex by its distance from the camera, measured against the camera's distance to the map center so the
 * fade looks the same at every zoom: near slopes at full strength, back ridges down to `floor`.
 */
export class DepthFadeExtension extends LayerExtension {
  static override extensionName = "DepthFadeExtension";

  override getShaders() {
    return { modules: [depthFadeModule] };
  }

  override draw(this: Layer, params: { context: { viewport: Viewport } }) {
    this.setShaderModuleProps({ depthFade: { viewport: params.context.viewport } });
  }
}
