// The 3D part of the countdown: hundreds of footballs and volleyballs fly together into 5, 4, 3, 2, 1
// and GO!, and then burst towards the viewer. Where a ball is only depends on the time that is left,
// so slow PCs and pages that open late show the same as all others.

import {
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  TorusGeometry,
  WebGLRenderer,
} from './three/three.js';

const BALLS = 900;
const LAYERS = 3; // how many balls deep a number is
const TEXTS = ['5', '4', '3', '2', '1', 'GO!'];
const COLORS = ['#ffffff', '#ffd60a', '#ffd60a'];
const FLIGHT = 0.3; // the part of a second that a ball needs to its next place
const LATEST = 0.12; // the latest moment at which a ball takes off

/** Draws until it is closed. left() returns the milliseconds until the game starts. */
export async function openScene(parent, left) {
  await document.fonts.load('700 100px "Barlow Condensed"');
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  renderer.domElement.setAttribute('aria-hidden', 'true');
  parent.append(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.1, 200);
  const sun = new DirectionalLight('#ffffff', 2.6);
  sun.position.set(4, 7, 9);
  scene.add(new HemisphereLight('#ffffff', '#1c4a2c', 1.7), sun);

  const material = new MeshStandardMaterial({ roughness: 0.45 });
  const balls = new InstancedMesh(new IcosahedronGeometry(1, 2), material, BALLS);
  balls.instanceMatrix.setUsage(DynamicDrawUsage);
  balls.frustumCulled = false;
  const color = new Color();
  for (let i = 0; i < BALLS; i++) balls.setColorAt(i, color.set(COLORS[i % COLORS.length]));
  scene.add(balls);

  const ring = new Mesh(
    new TorusGeometry(1, 0.025, 10, 96),
    new MeshBasicMaterial({ color: '#ffd60a', transparent: true }),
  );
  scene.add(ring);

  const shapes = [cloud(), ...TEXTS.map(shapeOf)];
  const starts = Float32Array.from({ length: BALLS }, () => Math.random() * LATEST);
  const curves = Float32Array.from({ length: BALLS * 3 }, () => Math.random() * 2 - 1);
  const matrix = new Matrix4();

  function resize() {
    const { clientWidth: width, clientHeight: height } = parent;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function draw() {
    const seconds = 5 - left() / 1000; // 0 is the moment when the 5 starts to form
    const step = Math.min(TEXTS.length, Math.max(0, Math.floor(seconds) + 1));
    const part = step === 0 ? 0 : seconds - (step - 1); // of the current second. GO! stays longer.
    const from = shapes[Math.max(0, step - 1)];
    const to = shapes[step];
    const burst = step === TEXTS.length ? Math.max(0, (part - 0.9) / 0.5) ** 2 : 0;

    for (let i = 0; i < BALLS; i++) {
      const flight = Math.min(1, Math.max(0, (part - starts[i]) / FLIGHT));
      const share = easeOutBack(flight);
      const arc = Math.sin(Math.PI * flight) * 1.8;
      const size = from.size + (to.size - from.size) * flight;
      const at = (axis) => {
        const place = i * 3 + axis;
        const way = from.places[place] + (to.places[place] - from.places[place]) * share;
        return way + curves[place] * arc;
      };
      const spread = 1 + burst * 5;
      matrix.makeScale(size, size, size);
      matrix.setPosition(at(0) * spread, at(1) * spread, at(2) + burst * (8 + curves[i * 3] * 7));
      balls.setMatrixAt(i, matrix);
    }
    balls.instanceMatrix.needsUpdate = true;

    // The waiting cloud turns, the numbers only sway, so that everybody can read them.
    balls.rotation.y = step === 0 ? seconds * 0.6 : Math.sin(seconds * Math.PI) * 0.22;
    balls.rotation.x = Math.sin(seconds * 1.7) * 0.06;

    ring.visible = step > 0 && part < 1;
    ring.scale.setScalar(1 + part * 9);
    ring.material.opacity = Math.max(0, 1 - part) ** 1.5;

    // On a narrow phone, the camera stands further back. Every number gives it a small push.
    const push = step > 0 ? 0.7 * Math.max(0, 1 - part) ** 3 : 0;
    camera.position.set(0, 0, 7.6 * Math.max(1, 1.2 / camera.aspect) - push);
    renderer.render(scene, camera);
  }

  resize();
  draw(); // If this fails, the plain numbers stay.
  addEventListener('resize', resize);
  renderer.setAnimationLoop(draw);

  return {
    close() {
      renderer.setAnimationLoop(null);
      removeEventListener('resize', resize);
      for (const { geometry, material: surface } of [balls, ring]) {
        geometry.dispose();
        surface.dispose();
      }
      balls.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

/** Before the 5, the balls form a loose globe. */
function cloud() {
  const places = new Float32Array(BALLS * 3);
  for (let i = 0; i < BALLS; i++) {
    const y = 1 - (2 * (i + 0.5)) / BALLS;
    const around = i * Math.PI * (3 - Math.sqrt(5));
    const width = Math.sqrt(1 - y * y);
    places.set([Math.cos(around) * width * 3, y * 3, Math.sin(around) * width * 3], i * 3);
  }
  return { places, size: 0.09 };
}

/** Writes the text on a hidden canvas and puts the balls where its letters are. */
function shapeOf(text) {
  const width = 400;
  const height = 240;
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.font = '700 230px "Barlow Condensed", "Arial Narrow", sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  const { actualBoundingBoxAscent: ascent } = context.measureText(text);
  context.fillText(text, width / 2, (height + ascent) / 2);
  const { data } = context.getImageData(0, 0, width, height);

  // The smallest distance at which the balls are enough for the whole text.
  let distance = 5;
  let points = pointsAt(distance);
  while (points.length * LAYERS > BALLS) {
    distance += 0.25;
    points = pointsAt(distance);
  }

  function pointsAt(gap) {
    const found = [];
    for (let y = gap / 2; y < height; y += gap) {
      for (let x = gap / 2; x < width; x += gap) {
        const pixel = Math.floor(y) * width + Math.floor(x);
        if (data[pixel * 4 + 3] > 127) found.push([x - width / 2, height / 2 - y]);
      }
    }
    return found;
  }

  shuffle(points); // so that the balls cross each other on their way
  const scale = 6 / height;
  const places = new Float32Array(BALLS * 3);
  for (let i = 0; i < BALLS; i++) {
    const [x, y] = points[i % points.length];
    const layer = Math.floor(i / points.length) % LAYERS;
    places.set([x * scale, y * scale, (1 - layer) * distance * scale], i * 3);
  }
  return { places, size: distance * scale * 0.52 };
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const other = Math.floor(Math.random() * (i + 1));
    [list[i], list[other]] = [list[other], list[i]];
  }
}

/** Flies a little too far and then comes back. */
const easeOutBack = (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;
