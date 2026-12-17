import * as T from "three";
export type Pose =
  | "idle"
  | "wave"
  | "talking"
  | "listening"
  | "thinking"
  | "point"
  | "happy"
  | "celebrate"
  | "retry"
  | "curious";
export function mount(canvas: HTMLCanvasElement, pose: () => Pose) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
  });
  const size = Math.min(
    560,
    Math.ceil((canvas.clientWidth || 280) * Math.min(2, devicePixelRatio)),
  );
  renderer.setSize(size, size, false);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 20);
  camera.position.z = 7;
  const key = new T.DirectionalLight(0xfff5da, 2.35);
  key.position.set(-3, 5, 5);
  const rim = new T.DirectionalLight(0xe3ffaf, 3);
  rim.position.set(3, 3, -4);
  scene.add(key, rim, new T.HemisphereLight(0xfffdf5, 0xacc1af, 1.65));
  const geometry = new T.SphereGeometry(1, 32, 24);
  const materials = new Map<number, T.MeshStandardMaterial>();
  function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
    const g = new T.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  }
  function oval(
    parent: T.Object3D,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    b: number,
    angle = 0,
  ) {
    if (!materials.has(color))
      materials.set(
        color,
        new T.MeshStandardMaterial({
          color,
          roughness: color === ink ? 0.23 : 0.68,
        }),
      );
    const m = new T.Mesh(geometry, materials.get(color));
    parent.add(m);
    m.position.set(x, y, z);
    m.scale.set(w, h, b);
    m.rotation.z = angle;
    return m;
  }
  const ink = 0x162437,
    green = 0x64c938,
    orange = 0xff8721;
  const body = group(scene),
    head = group(body, 0, 0.49, 0.14);
  oval(body, 0x47b636, 0, -0.66, 0, 0.79, 0.94, 0.66);
  oval(body, 0xd7ef65, 0, -0.71, 0.29, 0.64, 0.78, 0.47);
  oval(head, green, 0, 0, 0, 1.06, 0.98, 0.89);
  for (let i = -1; i <= 1; i++)
    oval(
      head,
      i === 0 ? 0x75cf37 : 0x42ac36,
      i * 0.16,
      0.91 - Math.abs(i) * 0.06,
      0,
      0.145,
      0.39,
      0.16,
      -0.49 - i * 0.37,
    );
  const eyes: T.Group[] = [],
    wings: T.Group[] = [];
  for (const side of [-1, 1]) {
    const eye = group(head, 0.407 * side, 0.075, 0.72);
    eyes.push(eye);
    oval(eye, 0xfaffdf, 0, 0, 0, 0.393, 0.46, 0.204);
    oval(eye, 0x82522f, -side * 0.035, 0, 0.132, 0.281, 0.337, 0.153);
    oval(eye, ink, -side * 0.035, 0.013, 0.16, 0.255, 0.301, 0.16);
    oval(eye, 0xffffff, -0.105, 0.136, 0.3, 0.076, 0.084, 0.035);
    oval(eye, 0xffffff, 0.052, -0.103, 0.31, 0.032, 0.032, 0.017);
    oval(
      head,
      0x30862f,
      0.46 * side,
      0.586,
      0.602,
      0.17,
      0.043,
      0.053,
      -side * 0.18,
    );
    oval(head, 0xffbb65, 0.686 * side, -0.25, 0.633, 0.125, 0.063, 0.045);
    const wing = group(body, 0.64 * side, -0.37, 0.07);
    wings.push(wing);
    oval(wing, 0x219953, 0, -0.39, 0, 0.29, 0.583, 0.33);
    for (let i = -1; i < 2; i++)
      oval(
        wing,
        i === 0 ? 0x45bb45 : 0x32ab48,
        i * 0.118,
        -0.59,
        0.157,
        0.13,
        0.376,
        0.153,
        i * 0.18,
      );
    for (let i = -1; i < 2; i++)
      oval(
        scene,
        orange,
        side * 0.35 + i * 0.113,
        -1.565,
        0.23,
        0.101,
        0.119,
        0.187,
      );
  }
  const jaw = oval(head, 0xe95518, 0, -0.439, 0.922, 0.219, 0.181, 0.186);
  oval(head, orange, 0, -0.276, 0.972, 0.296, 0.216, 0.266);
  oval(head, 0xff9924, 0, -0.35, 1.064, 0.205, 0.176, 0.194);
  let frame = 0,
    last = -100;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function refresh() {
    cancelAnimationFrame(frame);
    if (!document.hidden) frame = requestAnimationFrame((ms) => draw(ms, true));
  }
  function draw(ms: number, force = false) {
    if (document.hidden) return;
    if (!reduced.matches) frame = requestAnimationFrame(draw);
    if (!force && ms - last < 40) return;
    last = ms;
    const p = pose(),
      t = reduced.matches ? 0 : ms / 1000;
    const dance = p === "celebrate",
      wave = p === "wave" || p === "point";
    body.rotation.z = dance ? 0.18 * Math.sin(t * 13) : 0.022 * Math.sin(t * 2);
    body.position.y =
      dance || p === "happy"
        ? 0.145 * Math.abs(Math.sin(9 * t))
        : 0.025 * Math.sin(3 * t);
    head.rotation.z =
      p === "listening" || p === "curious"
        ? -0.2
        : p === "retry"
          ? 0.15
          : p === "thinking"
            ? 0.24
            : 0.046 * Math.sin(2 * t);
    head.rotation.y = p === "thinking" ? 0.34 : 0.085 * Math.sin(t * 1.6);
    head.rotation.x = p === "retry" ? 0.12 : p === "listening" ? 0.08 : 0;
    for (const e of eyes)
      e.scale.y = reduced.matches
        ? 1
        : Math.min(1, 0.06 + Math.abs(((t + 2) % 4.1) - 2.05) * 12);
    jaw.position.y =
      -0.439 - (p === "talking" ? 0.158 * Math.abs(Math.sin(14 * t)) : 0);
    wings[0].rotation.z = dance ? -1.45 + 0.38 * Math.sin(t * 11) : -0.28;
    wings[1].rotation.z = wave
      ? 2.09 + 0.29 * Math.sin(t * 8)
      : dance
        ? 1.53 + 0.4 * Math.sin(t * 11)
        : 0.28;
    renderer.render(scene, camera);
  }
  reduced.addEventListener("change", refresh);
  document.addEventListener("visibilitychange", refresh);
  draw(0);
  return {
    refresh,
    dispose: () => {
      reduced.removeEventListener("change", refresh);
      document.removeEventListener("visibilitychange", refresh);
      cancelAnimationFrame(frame);
      geometry.dispose();
      materials.forEach((m) => m.dispose());
      renderer.dispose();
    },
  };
}
