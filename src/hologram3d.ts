import { ExtrudeGeometry, Group, Mesh, ShaderMaterial, Shape } from "three";
import { holograms } from "./holograms";

export class Hologram extends Group {
  private style = "None";
  private material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { clock: { value: 0 } },
    vertexShader: `
      varying vec3 point;
      varying vec3 facing;
      void main() {
        point = position;
        facing = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 point;
      varying vec3 facing;
      uniform float clock;
      void main() {
        float rim = smoothstep(.03,.58,1.-abs(normalize(facing).z));
        // Flow in object space so the light stays attached when the head turns.
        float drift = point.x + .24 * sin(point.y * 4. + clock * .65);
        float line = .5 + .5 * sin(point.y * 112. + clock * 1.4 + drift * 1.8);
        float shift = .5 + .5 * cos(drift * 4.2 + point.y * 2. + clock * .55);
        float ribbon = smoothstep(.78, 1., cos(drift * 5. - point.y * 2. - clock * .78));
        vec3 dye = mix(vec3(.24,.045,.8), vec3(.003,.42,.64), shift);
        vec3 color = mix(dye,vec3(.22,1.,1.), max(rim,line*.32));
        color = mix(color, vec3(.55, 1., 1.), ribbon * .42);
        gl_FragColor = vec4(color, .62 + .25*line + .12*rim);
        #include <colorspace_fragment>
      }`,
  });

  tick(seconds: number) {
    this.material.uniforms.clock.value = seconds;
  }

  setStyle(style: string) {
    if (this.style === style) return;
    this.style = style;
    for (const child of this.children) (child as Mesh).geometry.dispose();
    this.clear();
    const shapes = holograms[style].map(([[x, y], ...segments]) => {
      const shape = new Shape();
      shape.moveTo(x, y);
      for (const s of segments) {
        if (s.length === 2) shape.lineTo(...s);
        else shape.bezierCurveTo(...s);
      }
      shape.closePath();
      return shape;
    });
    if (!shapes.length) {
      this.material.dispose();
      return;
    }
    const geometry = new ExtrudeGeometry(shapes, {
      depth: 7,
      bevelSegments: 3,
      bevelThickness: 1.6,
      bevelSize: 1.1,
      curveSegments: 10,
    });
    // Bend the projection around the sides of the shell. Rotate the outline
    // so the front bevel faces the camera in the head's coordinate system.
    geometry.translate(-100, -99, -7);
    geometry.rotateX(Math.PI);
    geometry.scale(0.0125, 0.0125, 0.0125);
    const positions = geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      positions.setZ(i, positions.getZ(i) + 0.728 - 0.26 * x * x * x * x);
    }
    geometry.computeVertexNormals();
    const mesh = new Mesh(geometry, this.material);
    mesh.renderOrder = 2;
    this.add(mesh);
  }
}
